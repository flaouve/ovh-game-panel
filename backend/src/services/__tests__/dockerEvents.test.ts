import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

process.env.DOMAIN ??= 'example.test';
process.env.PORT ??= '3000';
process.env.JWT_SECRET ??= 'test-secret-for-docker-events';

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

const { parseContainerEvent } = await import('../dockerEvents.js');

describe('parseContainerEvent', () => {
    it('parses Docker health_status event with Action containing status', () => {
        const result = parseContainerEvent({
            Type: 'container',
            Action: 'health_status: healthy',
            Actor: {
                ID: 'abc',
                Attributes: { 'gamepanel.serverId': '7' },
            },
        });

        assert.deepEqual(result, {
            serverId: 7,
            containerId: 'abc',
            action: 'health_status',
            healthStatus: 'healthy',
        });
    });

    it('parses Podman health_status event with separate HealthStatus field', () => {
        const result = parseContainerEvent({
            Type: 'container',
            Action: 'health_status',
            HealthStatus: 'unhealthy',
            Actor: {
                ID: 'abc',
                Attributes: { 'gamepanel.serverId': '7' },
            },
        });

        assert.deepEqual(result, {
            serverId: 7,
            containerId: 'abc',
            action: 'health_status',
            healthStatus: 'unhealthy',
        });
    });

    it('parses Podman event using status and id fallback fields', () => {
        const result = parseContainerEvent({
            Type: 'container',
            status: 'health_status: starting',
            id: 'xyz',
            Actor: {
                Attributes: { 'gamepanel.serverId': '12' },
            },
        });

        assert.deepEqual(result, {
            serverId: 12,
            containerId: 'xyz',
            action: 'health_status',
            healthStatus: 'starting',
        });
    });

    it('parses lifecycle events (start, stop, die)', () => {
        for (const action of ['start', 'stop', 'die']) {
            const result = parseContainerEvent({
                Type: 'container',
                Action: action,
                Actor: {
                    ID: 'container-1',
                    Attributes: { 'gamepanel.serverId': '42' },
                },
            });

            assert.deepEqual(result, {
                serverId: 42,
                containerId: 'container-1',
                action,
            });
        }
    });

    it('returns null for oneshot containers', () => {
        const result = parseContainerEvent({
            Type: 'container',
            Action: 'start',
            Actor: {
                ID: 'oneshot-1',
                Attributes: {
                    'gamepanel.serverId': '7',
                    'gamepanel.oneshot': 'true',
                },
            },
        });

        assert.equal(result, null);
    });

    it('returns null for non-container events', () => {
        assert.equal(
            parseContainerEvent({
                Type: 'network',
                Action: 'connect',
                Actor: {
                    ID: 'net-1',
                    Attributes: { 'gamepanel.serverId': '7' },
                },
            }),
            null,
        );
    });

    it('returns null for invalid or missing serverId or containerId', () => {
        assert.equal(
            parseContainerEvent({
                Type: 'container',
                Action: 'start',
                Actor: { ID: 'abc', Attributes: {} },
            }),
            null,
        );
        assert.equal(
            parseContainerEvent({
                Type: 'container',
                Action: 'start',
                Actor: { ID: '', Attributes: { 'gamepanel.serverId': '7' } },
            }),
            null,
        );
        for (const badId of ['0', '-5', '1.5', 'abc']) {
            assert.equal(
                parseContainerEvent({
                    Type: 'container',
                    Action: 'start',
                    Actor: { ID: 'abc', Attributes: { 'gamepanel.serverId': badId } },
                }),
                null,
            );
        }
        assert.equal(parseContainerEvent(null), null);
    });

    it('omits invalid health_status action values', () => {
        const result = parseContainerEvent({
            Type: 'container',
            Action: 'health_status: bogus',
            Actor: {
                ID: 'abc',
                Attributes: { 'gamepanel.serverId': '7' },
            },
        });

        assert.deepEqual(result, {
            serverId: 7,
            containerId: 'abc',
            action: 'health_status',
        });
        assert.equal('healthStatus' in result!, false);
    });

    it('ignores events from a different gamepanel.project (BUG-01)', () => {
        const result = parseContainerEvent(
            {
                Type: 'container',
                Action: 'die',
                Actor: {
                    ID: 'prod-container',
                    Attributes: {
                        'gamepanel.serverId': '1',
                        'gamepanel.project': 'prod-panel',
                    },
                },
            },
            'qa-gamepanel',
        );

        assert.equal(result, null);
    });

    it('ignores unscoped events when project scoping is requested (BUG-01)', () => {
        const result = parseContainerEvent(
            {
                Type: 'container',
                Action: 'die',
                Actor: {
                    ID: 'legacy-container',
                    Attributes: { 'gamepanel.serverId': '1' },
                },
            },
            'qa-gamepanel',
        );

        assert.equal(result, null);
    });
});
