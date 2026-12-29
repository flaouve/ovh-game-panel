import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_GITHUB_RELEASES_URL, resolveGitHubReleasesUrl } from '../releasesUrl.js';

describe('resolveGitHubReleasesUrl', () => {
    it('derives GitHub releases API URL from https repository URLs with or without .git', () => {
        assert.equal(
            resolveGitHubReleasesUrl('https://github.com/flaouve/ovh-game-panel.git'),
            'https://api.github.com/repos/flaouve/ovh-game-panel/releases?per_page=100'
        );
        assert.equal(
            resolveGitHubReleasesUrl('https://github.com/flaouve/ovh-game-panel'),
            'https://api.github.com/repos/flaouve/ovh-game-panel/releases?per_page=100'
        );
        assert.equal(
            resolveGitHubReleasesUrl('https://github.com/ovh/game-panel.git/'),
            'https://api.github.com/repos/ovh/game-panel/releases?per_page=100'
        );
    });

    it('falls back to fork default for non-GitHub, empty, or malformed URLs', () => {
        assert.equal(resolveGitHubReleasesUrl(''), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('https://example.com/org/repo.git'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('not-a-url'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('https://github.com/only-owner'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(
            resolveGitHubReleasesUrl('https://github.com/flaouve/ovh-game-panel/extra/path'),
            DEFAULT_GITHUB_RELEASES_URL
        );
        assert.equal(resolveGitHubReleasesUrl('http://github.com/flaouve/ovh-game-panel.git'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('ssh://github.com/flaouve/ovh-game-panel.git'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('https://github.com.evil.com/owner/repo'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('https://github.com/owner%2f..%2f/repo'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(resolveGitHubReleasesUrl('https://github.com/owner/.git'), DEFAULT_GITHUB_RELEASES_URL);
        assert.equal(DEFAULT_GITHUB_RELEASES_URL, 'https://api.github.com/repos/flaouve/ovh-game-panel/releases?per_page=100');
    });

    it('handles uppercase GitHub hostname case-insensitively', () => {
        assert.equal(
            resolveGitHubReleasesUrl('https://GITHUB.COM/flaouve/ovh-game-panel.git'),
            'https://api.github.com/repos/flaouve/ovh-game-panel/releases?per_page=100'
        );
    });
});
