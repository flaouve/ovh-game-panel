import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

process.env.DOMAIN ??= 'example.test';
process.env.PORT ??= '3000';
process.env.JWT_SECRET ??= 'test-secret-for-terminal-ws';

// Allow running unit tests in environments without compiled sqlite3 native bindings.
const stubSqlite3Url = 'data:text/javascript,' + encodeURIComponent(
    'export default { Database: class { constructor(...args) { const cb = args[args.length - 1]; if (typeof cb === "function") queueMicrotask(() => cb(new Error("sqlite3 disabled in unit test"))); } close(cb) { if (typeof cb === "function") cb(null); } }, OPEN_READWRITE: 2, OPEN_CREATE: 4 };'
);
if (typeof (nodeModule as { registerHooks?: unknown }).registerHooks === 'function') {
    (nodeModule as {
        registerHooks: (hooks: {
            resolve: (specifier: string, context: { parentURL?: string }, nextResolve: Function) => unknown;
        }) => void;
    }).registerHooks({
        resolve(specifier, context, nextResolve) {
            if (specifier === 'sqlite3') {
                return { url: stubSqlite3Url, shortCircuit: true };
            }
            return nextResolve(specifier, context);
        },
    });
}

const { cleanupTerminalWs, handleTerminalWsMessage } = await import('../terminalWs.js');

function createMockWs(overrides: Record<string, unknown> = {}) {
    const sent: unknown[] = [];
    const ws = {
        readyState: 1, // WebSocket.OPEN
        OPEN: 1,
        send: (data: string) => {
            sent.push(JSON.parse(data));
        },
        ...overrides,
    };
    return { ws: ws as any, sent };
}

describe('handleTerminalWsMessage', () => {
    it('rejects unauthenticated sockets with unauthorized error', async () => {
        const { ws, sent } = createMockWs();
        await handleTerminalWsMessage(ws, { type: 'terminal:attach', sessionId: 'sess-1' } as any);
        assert.deepEqual(sent, [{ type: 'terminal:error', error: 'unauthorized' }]);
    });

    it('rejects terminal:attach when sessionId is missing', async () => {
        const { ws, sent } = createMockWs({ userId: 1, isRoot: true, gpClientId: 'c1' });
        await handleTerminalWsMessage(ws, { type: 'terminal:attach', sessionId: '' } as any);
        assert.deepEqual(sent, [{ type: 'terminal:error', error: 'missing sessionId' }]);
    });

    it('rejects terminal:attach for unknown sessionId', async () => {
        const { ws, sent } = createMockWs({ userId: 1, isRoot: true, gpClientId: 'c1' });
        await handleTerminalWsMessage(ws, { type: 'terminal:attach', sessionId: 'does-not-exist' } as any);
        assert.deepEqual(sent, [{ type: 'terminal:error', error: 'unknown session' }]);
    });

    it('emits terminal:closed for terminal:input on unknown sessionId', async () => {
        const { ws, sent } = createMockWs({ userId: 1, isRoot: true, gpClientId: 'c1' });
        await handleTerminalWsMessage(ws, {
            type: 'terminal:input',
            sessionId: 'does-not-exist',
            dataB64: Buffer.from('ls\n').toString('base64'),
        } as any);
        assert.deepEqual(sent, [{ type: 'terminal:closed', sessionId: 'does-not-exist' }]);
    });

    it('ignores terminal:resize safely for unknown sessionId', async () => {
        const { ws, sent } = createMockWs({ userId: 1, isRoot: true, gpClientId: 'c1' });
        await handleTerminalWsMessage(ws, {
            type: 'terminal:resize',
            sessionId: 'does-not-exist',
            cols: 80,
            rows: 24,
        } as any);
        assert.deepEqual(sent, []);
    });

    it('cleans up terminal subscriptions idempotently', () => {
        let called = 0;
        const { ws } = createMockWs({
            gpClientId: 'c1',
            terminalSubs: { s1: () => { called += 1; } },
        });
        cleanupTerminalWs(ws);
        cleanupTerminalWs(ws);
        assert.equal(called, 1);
        assert.deepEqual(ws.terminalSubs, {});
    });
});
