import crypto from 'node:crypto';

export interface DownloadTokenData {
    serverId: number;
    userId: number;
    root: string;
    path: string;
}

interface StoredDownloadToken extends DownloadTokenData {
    expiresAt: number;
}

export const DOWNLOAD_TOKEN_TTL_MS = 60_000;
export const MAX_DOWNLOAD_TOKENS = 1_000;
const DOWNLOAD_TOKEN_CLEANUP_INTERVAL_MS = 5 * 60_000;

const tokens = new Map<string, StoredDownloadToken>();

function pruneDownloadTokens(now: number): void {
    for (const [token, stored] of tokens) {
        if (stored.expiresAt < now) tokens.delete(token);
    }
    while (tokens.size >= MAX_DOWNLOAD_TOKENS) {
        const oldestKey = tokens.keys().next().value;
        if (oldestKey === undefined) break;
        tokens.delete(oldestKey);
    }
}

export function createDownloadToken(data: DownloadTokenData): { token: string; expiresInMs: number } {
    const now = Date.now();
    if (tokens.size >= MAX_DOWNLOAD_TOKENS) {
        pruneDownloadTokens(now);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    tokens.set(token, { ...data, expiresAt: now + DOWNLOAD_TOKEN_TTL_MS });
    return { token, expiresInMs: DOWNLOAD_TOKEN_TTL_MS };
}

export function consumeDownloadToken(token: string): DownloadTokenData | null {
    const stored = tokens.get(token);
    if (!stored) return null;

    tokens.delete(token);

    if (stored.expiresAt < Date.now()) return null;

    const { expiresAt: _expiresAt, ...data } = stored;
    return data;
}

export function startDownloadTokenCleanupJob(): { stop: () => void } {
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [token, stored] of tokens) {
            if (stored.expiresAt < now) tokens.delete(token);
        }
    }, DOWNLOAD_TOKEN_CLEANUP_INTERVAL_MS);

    return {
        stop() {
            clearInterval(timer);
        },
    };
}
