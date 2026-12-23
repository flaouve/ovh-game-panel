export const DEFAULT_REPOSITORY_URL = 'https://github.com/flaouve/ovh-game-panel.git';
export const DEFAULT_GITHUB_RELEASES_URL =
    'https://api.github.com/repos/flaouve/ovh-game-panel/releases?per_page=100';

const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

export function resolveGitHubReleasesUrl(repositoryUrl: string): string {
    const trimmed = repositoryUrl.trim();
    if (!trimmed) return DEFAULT_GITHUB_RELEASES_URL;

    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return DEFAULT_GITHUB_RELEASES_URL;
    }

    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
        return DEFAULT_GITHUB_RELEASES_URL;
    }

    const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length !== 2) return DEFAULT_GITHUB_RELEASES_URL;

    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!owner || !repo || !SAFE_SEGMENT_RE.test(owner) || !SAFE_SEGMENT_RE.test(repo)) {
        return DEFAULT_GITHUB_RELEASES_URL;
    }

    return `https://api.github.com/repos/${owner}/${repo}/releases?per_page=100`;
}
