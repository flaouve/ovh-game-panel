export const MANAGED_LABEL = 'gamepanel.managed';
export const SERVER_ID_LABEL = 'gamepanel.serverId';
export const PROJECT_LABEL = 'gamepanel.project';

export function matchesProjectLabels(
    labels: Record<string, string | undefined> | undefined,
    projectName: string,
): boolean {
    if (!projectName) return false;
    return labels?.[PROJECT_LABEL] === projectName;
}

export function buildProjectScopedLabels(
    projectName: string,
    extraLabels: string[] = [],
): string[] {
    return [`${PROJECT_LABEL}=${projectName}`, ...extraLabels];
}

export function isContainerNotFoundOrStoppedError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const err = error as { statusCode?: unknown; reason?: unknown; message?: unknown };
    if (err.statusCode === 404 || err.statusCode === 409) return true;
    const message = typeof err.message === 'string' ? err.message : '';
    const reason = typeof err.reason === 'string' ? err.reason : '';
    return /no such container|container is stopped|container .* is not running/i.test(`${reason} ${message}`);
}
