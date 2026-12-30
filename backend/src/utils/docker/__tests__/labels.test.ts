import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    MANAGED_LABEL,
    PROJECT_LABEL,
    SERVER_ID_LABEL,
    buildProjectScopedLabels,
    isContainerNotFoundOrStoppedError,
    matchesProjectLabels,
} from '../labels.js';

describe('docker label scoping helpers (BUG-01)', () => {
    it('exports canonical label keys', () => {
        assert.equal(MANAGED_LABEL, 'gamepanel.managed');
        assert.equal(SERVER_ID_LABEL, 'gamepanel.serverId');
        assert.equal(PROJECT_LABEL, 'gamepanel.project');
    });

    it('matches only containers/volumes with the exact same project label', () => {
        assert.equal(matchesProjectLabels({ [PROJECT_LABEL]: 'qa-gamepanel' }, 'qa-gamepanel'), true);
        assert.equal(matchesProjectLabels({ [PROJECT_LABEL]: 'gamepanel' }, 'qa-gamepanel'), false);
        assert.equal(matchesProjectLabels({ [MANAGED_LABEL]: 'true', [SERVER_ID_LABEL]: '1' }, 'qa-gamepanel'), false);
        assert.equal(matchesProjectLabels(undefined, 'qa-gamepanel'), false);
        assert.equal(matchesProjectLabels({ [PROJECT_LABEL]: 'qa-gamepanel' }, ''), false);
    });

    it('builds project-scoped label filter arrays', () => {
        assert.deepEqual(
            buildProjectScopedLabels('qa-gamepanel', ['gamepanel.managed=true', 'gamepanel.serverId=1']),
            ['gamepanel.project=qa-gamepanel', 'gamepanel.managed=true', 'gamepanel.serverId=1'],
        );
    });
});

describe('isContainerNotFoundOrStoppedError (BUG-08 & BUG-09)', () => {
    it('detects HTTP 404 and 409 Podman/Docker errors', () => {
        assert.equal(isContainerNotFoundOrStoppedError({ statusCode: 404, message: 'no such container' }), true);
        assert.equal(isContainerNotFoundOrStoppedError({ statusCode: 409, message: 'container is stopped' }), true);
        assert.equal(isContainerNotFoundOrStoppedError({ message: 'no such container: abc' }), true);
        assert.equal(isContainerNotFoundOrStoppedError({ message: 'unable to get cgroup path: container is stopped' }), true);
    });

    it('returns false for real unexpected errors', () => {
        assert.equal(isContainerNotFoundOrStoppedError({ statusCode: 500, message: 'internal error' }), false);
        assert.equal(isContainerNotFoundOrStoppedError(new Error('network timeout')), false);
        assert.equal(isContainerNotFoundOrStoppedError(null), false);
    });
});
