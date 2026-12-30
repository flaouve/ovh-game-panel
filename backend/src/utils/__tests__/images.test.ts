import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GAMEPANEL_UPDATER_IMAGE_VERSION, gamePanelImage, gamePanelImageTag } from '../images.js';

describe('gamePanelImage (updater image pinning)', () => {
    it('pins the upstream updater image tag independently of fork package.json version', () => {
        assert.equal(GAMEPANEL_UPDATER_IMAGE_VERSION, '1.6.0');
        assert.equal(gamePanelImageTag(), '1.6.0');
    });

    it('returns an FQDN docker.io/ovhcom image reference with the pinned tag', () => {
        assert.equal(
            gamePanelImage('gamepanel-updater'),
            'docker.io/ovhcom/gamepanel-updater:1.6.0',
        );
    });
});
