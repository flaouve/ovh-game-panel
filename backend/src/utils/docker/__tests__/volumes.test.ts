import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildManagedVolumeName,
    ensureVolume,
    inspectVolumeMountpoint,
    listManagedVolumesForServer,
    removeManagedVolumesForServer,
    removeVolume,
    type VolumeDockerClient,
} from '../volumes.js';

function createMockDockerClient(overrides: Partial<VolumeDockerClient> = {}): VolumeDockerClient {
    return {
        getVolume: () => ({
            inspect: async () => {
                throw new Error('Unexpected inspect call');
            },
            remove: async () => undefined,
        }),
        createVolume: async () => {
            throw new Error('Unexpected createVolume call');
        },
        listVolumes: async () => ({ Volumes: [] }),
        ...overrides,
    };
}

describe('docker managed named volume helpers', () => {
    describe('buildManagedVolumeName', () => {
        it('builds managed volume name for valid serverId and key', () => {
            assert.equal(buildManagedVolumeName(12, 'data'), 'gp-s12-data');
            assert.equal(buildManagedVolumeName(1, 'config_01-main'), 'gp-s1-config_01-main');
        });

        it('throws on invalid serverId or key', () => {
            for (const badId of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
                assert.throws(() => buildManagedVolumeName(badId, 'data'));
            }

            for (const badKey of ['../bad', '', 'a'.repeat(41), 'bad/key', 'bad key', 'bad.key']) {
                assert.throws(() => buildManagedVolumeName(12, badKey));
            }
        });
    });

    describe('ensureVolume', () => {
        it('returns created: false when inspect succeeds without calling createVolume', async () => {
            let createCalled = false;
            const client = createMockDockerClient({
                getVolume: (name: string) => ({
                    inspect: async () => ({
                        Name: name,
                        Mountpoint: '/var/lib/docker/volumes/gp-s12-data/_data',
                    }),
                    remove: async () => undefined,
                }),
                createVolume: async () => {
                    createCalled = true;
                    return {};
                },
            });

            const res = await ensureVolume(
                { name: 'gp-s12-data', labels: { 'gamepanel.managed': 'true' } },
                client,
            );

            assert.equal(createCalled, false);
            assert.deepEqual(res, {
                name: 'gp-s12-data',
                mountpoint: '/var/lib/docker/volumes/gp-s12-data/_data',
                created: false,
            });
        });

        it('creates and re-inspects on 404, returning created: true', async () => {
            let inspectCalls = 0;
            const createdCalls: Array<{ Name: string; Labels?: Record<string, string> }> = [];

            const client = createMockDockerClient({
                getVolume: (name: string) => ({
                    inspect: async () => {
                        inspectCalls += 1;
                        if (inspectCalls === 1) {
                            const err = new Error('no such volume') as Error & { statusCode?: number };
                            err.statusCode = 404;
                            throw err;
                        }
                        return {
                            Name: name,
                            Mountpoint: '/var/lib/docker/volumes/gp-s12-data/_data',
                        };
                    },
                    remove: async () => undefined,
                }),
                createVolume: async (opts) => {
                    createdCalls.push(opts);
                    return {};
                },
            });

            const labels = {
                'gamepanel.managed': 'true',
                'gamepanel.serverId': '12',
                'gamepanel.mountKey': 'data',
            };
            const res = await ensureVolume({ name: 'gp-s12-data', labels }, client);

            assert.equal(inspectCalls, 2);
            assert.deepEqual(createdCalls, [{ Name: 'gp-s12-data', Labels: labels }]);
            assert.deepEqual(res, {
                name: 'gp-s12-data',
                mountpoint: '/var/lib/docker/volumes/gp-s12-data/_data',
                created: true,
            });
        });

        it('rejects invalid volume names', async () => {
            const client = createMockDockerClient();
            await assert.rejects(() => ensureVolume({ name: '../bad' }, client));
            await assert.rejects(() => ensureVolume({ name: '' }, client));
        });

        it('rethrows non-404 inspect errors', async () => {
            const client = createMockDockerClient({
                getVolume: () => ({
                    inspect: async () => {
                        const err = new Error('daemon unavailable') as Error & { statusCode?: number };
                        err.statusCode = 500;
                        throw err;
                    },
                    remove: async () => undefined,
                }),
            });

            await assert.rejects(() => ensureVolume({ name: 'gp-s12-data' }, client), /daemon unavailable/);
        });
    });

    describe('removeVolume', () => {
        it('calls remove({ force: true }) by default and swallows 404', async () => {
            const calls: Array<{ name: string; opts: unknown }> = [];
            const client = createMockDockerClient({
                getVolume: (name: string) => ({
                    inspect: async () => ({}),
                    remove: async (opts?: unknown) => {
                        calls.push({ name, opts });
                        const err = new Error('no such volume') as Error & { statusCode?: number };
                        err.statusCode = 404;
                        throw err;
                    },
                }),
            });

            await removeVolume('gp-s7-data', undefined, client);
            assert.deepEqual(calls, [{ name: 'gp-s7-data', opts: { force: true } }]);
        });

        it('rejects invalid volume names', async () => {
            const client = createMockDockerClient();
            await assert.rejects(() => removeVolume('../bad', undefined, client));
            await assert.rejects(() => removeVolume('', undefined, client));
        });

        it('passes explicit force option and rethrows non-404 errors', async () => {
            const calls: Array<unknown> = [];
            const client = createMockDockerClient({
                getVolume: () => ({
                    inspect: async () => ({}),
                    remove: async (opts?: unknown) => {
                        calls.push(opts);
                        const err = new Error('volume in use') as Error & { statusCode?: number };
                        err.statusCode = 409;
                        throw err;
                    },
                }),
            });

            await assert.rejects(
                () => removeVolume('gp-s7-data', { force: false }, client),
                /volume in use/,
            );
            assert.deepEqual(calls, [{ force: false }]);
        });
    });

    describe('listManagedVolumesForServer', () => {
        it('passes exact label filters and maps gamepanel.mountKey', async () => {
            const filterCalls: Array<unknown> = [];
            const client = createMockDockerClient({
                listVolumes: async (opts) => {
                    filterCalls.push(opts);
                    return {
                        Volumes: [
                            {
                                Name: 'gp-s7-data',
                                Mountpoint: '/var/lib/docker/volumes/gp-s7-data/_data',
                                Labels: {
                                    'gamepanel.managed': 'true',
                                    'gamepanel.serverId': '7',
                                    'gamepanel.mountKey': 'data',
                                },
                            },
                            {
                                Name: 'gp-s7-mods',
                                Mountpoint: '/var/lib/docker/volumes/gp-s7-mods/_data',
                                Labels: {
                                    'gamepanel.managed': 'true',
                                    'gamepanel.serverId': '7',
                                    'gamepanel.mountKey': 'mods',
                                },
                            },
                        ],
                    };
                },
            });

            const volumes = await listManagedVolumesForServer(7, client, 'qa-gamepanel');
            assert.deepEqual(filterCalls, [
                {
                    filters: {
                        label: ['gamepanel.project=qa-gamepanel', 'gamepanel.managed=true', 'gamepanel.serverId=7'],
                    },
                },
            ]);
            assert.deepEqual(volumes, [
                {
                    name: 'gp-s7-data',
                    key: 'data',
                    mountpoint: '/var/lib/docker/volumes/gp-s7-data/_data',
                },
                {
                    name: 'gp-s7-mods',
                    key: 'mods',
                    mountpoint: '/var/lib/docker/volumes/gp-s7-mods/_data',
                },
            ]);
        });

        it('rejects invalid serverId', async () => {
            const client = createMockDockerClient();
            await assert.rejects(() => listManagedVolumesForServer(0, client));
            await assert.rejects(() => listManagedVolumesForServer(-3, client));
            await assert.rejects(() => listManagedVolumesForServer(1.2, client));
            await assert.rejects(() => listManagedVolumesForServer(7, client, '   '), /non-empty/);
        });
    });

    describe('inspectVolumeMountpoint', () => {
        it('returns null on 404 or empty mountpoint and returns Mountpoint string on success', async () => {
            const missingClient = createMockDockerClient({
                getVolume: () => ({
                    inspect: async () => {
                        const err = new Error('not found') as Error & { statusCode?: number };
                        err.statusCode = 404;
                        throw err;
                    },
                    remove: async () => undefined,
                }),
            });
            assert.equal(await inspectVolumeMountpoint('gp-s7-missing', missingClient), null);

            const emptyClient = createMockDockerClient({
                getVolume: () => ({
                    inspect: async () => ({ Name: 'gp-s7-empty', Mountpoint: '' }),
                    remove: async () => undefined,
                }),
            });
            assert.equal(await inspectVolumeMountpoint('gp-s7-empty', emptyClient), null);

            const presentClient = createMockDockerClient({
                getVolume: () => ({
                    inspect: async () => ({
                        Name: 'gp-s7-data',
                        Mountpoint: '/var/lib/docker/volumes/gp-s7-data/_data',
                    }),
                    remove: async () => undefined,
                }),
            });
            assert.equal(
                await inspectVolumeMountpoint('gp-s7-data', presentClient),
                '/var/lib/docker/volumes/gp-s7-data/_data',
            );
        });
        it('rejects invalid volume names', async () => {
            const client = createMockDockerClient();
            await assert.rejects(() => inspectVolumeMountpoint('../bad', client));
            await assert.rejects(() => inspectVolumeMountpoint('', client));
        });
    });

    describe('removeManagedVolumesForServer', () => {
        it('skips volumes that do not match the expected gp-s<id>- prefix', async () => {
            const removed: Array<{ name: string; opts: unknown }> = [];
            const client = createMockDockerClient({
                listVolumes: async () => ({
                    Volumes: [
                        {
                            Name: 'gp-s7-data',
                            Mountpoint: '/var/lib/docker/volumes/gp-s7-data/_data',
                            Labels: { 'gamepanel.mountKey': 'data' },
                        },
                        {
                            Name: 'gp-s8-data',
                            Mountpoint: '/var/lib/docker/volumes/gp-s8-data/_data',
                            Labels: { 'gamepanel.mountKey': 'data' },
                        },
                        {
                            Name: 'unrelated-volume',
                            Mountpoint: '/var/lib/docker/volumes/unrelated-volume/_data',
                            Labels: { 'gamepanel.mountKey': 'other' },
                        },
                    ],
                }),
                getVolume: (name: string) => ({
                    inspect: async () => ({}),
                    remove: async (opts?: unknown) => {
                        removed.push({ name, opts });
                    },
                }),
            });

            const names = await removeManagedVolumesForServer(7, client, 'qa-gamepanel');
            assert.deepEqual(names, ['gp-s7-data']);
            assert.deepEqual(removed, [{ name: 'gp-s7-data', opts: { force: true } }]);
        });

        it('lists managed volumes, removes all, and returns removed names', async () => {
            const removed: Array<{ name: string; opts: unknown }> = [];
            const client = createMockDockerClient({
                listVolumes: async () => ({
                    Volumes: [
                        {
                            Name: 'gp-s7-data',
                            Mountpoint: '/var/lib/docker/volumes/gp-s7-data/_data',
                            Labels: { 'gamepanel.mountKey': 'data' },
                        },
                        {
                            Name: 'gp-s7-cfg',
                            Mountpoint: '/var/lib/docker/volumes/gp-s7-cfg/_data',
                            Labels: { 'gamepanel.mountKey': 'cfg' },
                        },
                    ],
                }),
                getVolume: (name: string) => ({
                    inspect: async () => ({}),
                    remove: async (opts?: unknown) => {
                        removed.push({ name, opts });
                    },
                }),
            });

            const names = await removeManagedVolumesForServer(7, client, 'qa-gamepanel');
            assert.deepEqual(names, ['gp-s7-data', 'gp-s7-cfg']);
            assert.deepEqual(removed, [
                { name: 'gp-s7-data', opts: { force: true } },
                { name: 'gp-s7-cfg', opts: { force: true } },
            ]);
        });
    });
});
