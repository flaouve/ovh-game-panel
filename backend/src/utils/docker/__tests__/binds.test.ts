import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    appendSelinuxLabel,
    buildBinds,
    buildSocketSecurityOpts,
} from '../binds.js';

describe('docker SELinux bind & socket security helpers', () => {
    describe('appendSelinuxLabel', () => {
        it('appends :z for shared relabel mode on plain bind mount', () => {
            assert.equal(appendSelinuxLabel('/a:/b', 'shared'), '/a:/b:z');
        });

        it('appends :Z for private relabel mode on plain bind mount', () => {
            assert.equal(appendSelinuxLabel('/a:/b', 'private'), '/a:/b:Z');
        });

        it('appends ,z to existing mount options', () => {
            assert.equal(appendSelinuxLabel('/a:/b:ro', 'shared'), '/a:/b:ro,z');
            assert.equal(appendSelinuxLabel('/a:/b:rw', 'private'), '/a:/b:rw,Z');
        });

        it('is idempotent when z is already present in options', () => {
            assert.equal(appendSelinuxLabel('/a:/b:ro,z', 'shared'), '/a:/b:ro,z');
            assert.equal(appendSelinuxLabel('/a:/b:z', 'shared'), '/a:/b:z');
        });

        it('preserves explicit existing z or Z label without duplicating', () => {
            assert.equal(appendSelinuxLabel('/a:/b:Z', 'shared'), '/a:/b:Z');
            assert.equal(appendSelinuxLabel('/a:/b:z', 'private'), '/a:/b:z');
            assert.equal(appendSelinuxLabel('/a:/b:Z,ro', 'shared'), '/a:/b:Z,ro');
        });

        it('handles Windows drive colons in hostPath without treating containerPath as options', () => {
            assert.equal(appendSelinuxLabel('C:\\data:/data', 'shared'), 'C:\\data:/data:z');
            assert.equal(appendSelinuxLabel('C:\\data:/data:ro', 'shared'), 'C:\\data:/data:ro,z');
            assert.equal(appendSelinuxLabel('C:\\data:/data:ro,Z', 'shared'), 'C:\\data:/data:ro,Z');
        });

        it('never relabels socket paths (.sock)', () => {
            assert.equal(appendSelinuxLabel('/var/run/docker.sock:/var/run/docker.sock', 'shared'), '/var/run/docker.sock:/var/run/docker.sock');
            assert.equal(appendSelinuxLabel('/var/run/docker.sock:/var/run/docker.sock', 'private'), '/var/run/docker.sock:/var/run/docker.sock');
            assert.equal(appendSelinuxLabel('/run/podman/podman.sock:/var/run/docker.sock:ro', 'shared'), '/run/podman/podman.sock:/var/run/docker.sock:ro');
            assert.equal(appendSelinuxLabel('/opt/app/proxy:/var/run/docker.sock', 'shared'), '/opt/app/proxy:/var/run/docker.sock');
        });

        it('handles trailing colon without producing double colon', () => {
            assert.equal(appendSelinuxLabel('/a:/b:', 'shared'), '/a:/b:z');
            assert.equal(appendSelinuxLabel('/a:/b:', 'private'), '/a:/b:Z');
        });

        it('handles Unix hostPath containing a colon', () => {
            assert.equal(appendSelinuxLabel('/opt/game:1:/data', 'shared'), '/opt/game:1:/data:z');
            assert.equal(appendSelinuxLabel('/opt/game:1:/data', 'private'), '/opt/game:1:/data:Z');
            assert.equal(appendSelinuxLabel('/opt/game:1:/data:ro', 'shared'), '/opt/game:1:/data:ro,z');
        });
    });

    describe('buildBinds', () => {
        const mounts = [
            { key: 'data', hostPath: '/opt/s/1', containerPath: '/data' },
        ];

        it('builds plain bind mounts when SELinux is disabled or options omitted', () => {
            assert.deepEqual(buildBinds(mounts), ['/opt/s/1:/data']);
            assert.deepEqual(buildBinds(mounts, { selinuxEnabled: false }), ['/opt/s/1:/data']);
            assert.deepEqual(
                buildBinds(mounts, { selinuxEnabled: false, selinuxRelabel: 'private' }),
                ['/opt/s/1:/data'],
            );
        });

        it('appends :z when selinuxEnabled is true and relabel is shared or omitted', () => {
            assert.deepEqual(
                buildBinds(mounts, { selinuxEnabled: true, selinuxRelabel: 'shared' }),
                ['/opt/s/1:/data:z'],
            );
            assert.deepEqual(
                buildBinds(mounts, { selinuxEnabled: true }),
                ['/opt/s/1:/data:z'],
            );
        });

        it('appends :Z when selinuxEnabled is true and relabel is private', () => {
            assert.deepEqual(
                buildBinds(mounts, { selinuxEnabled: true, selinuxRelabel: 'private' }),
                ['/opt/s/1:/data:Z'],
            );
        });

        it('handles multiple mounts and empty mount lists', () => {
            assert.deepEqual(buildBinds([], { selinuxEnabled: true }), []);
            assert.deepEqual(
                buildBinds(
                    [
                        { key: 'data', hostPath: '/opt/s/1/data', containerPath: '/data' },
                        { key: 'config', hostPath: '/opt/s/1/cfg', containerPath: '/config' },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'shared' },
                ),
                ['/opt/s/1/data:/data:z', '/opt/s/1/cfg:/config:z'],
            );
        });
        it('does not relabel socket mounts in buildBinds', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        { key: 'sock', hostPath: '/var/run/docker.sock', containerPath: '/var/run/docker.sock' },
                        { key: 'data', hostPath: '/opt/s/1/data', containerPath: '/data' },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'private' },
                ),
                ['/var/run/docker.sock:/var/run/docker.sock', '/opt/s/1/data:/data:Z'],
            );
        });

        it('builds named volume binds without SELinux relabeling', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        {
                            key: 'data',
                            type: 'volume',
                            volumeName: 'gp-s1-data',
                            hostPath: '/var/lib/docker/volumes/gp-s1-data/_data',
                            containerPath: '/data',
                        },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'private' },
                ),
                ['gp-s1-data:/data'],
            );
        });

        it('builds read-only named volume binds without SELinux relabeling', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        {
                            key: 'data',
                            type: 'volume',
                            volumeName: 'gp-s1-data',
                            hostPath: '/var/lib/docker/volumes/gp-s1-data/_data',
                            containerPath: '/data',
                            readOnly: true,
                        },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'shared' },
                ),
                ['gp-s1-data:/data:ro'],
            );
        });

        it('builds explicit bind mounts with SELinux relabeling', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        {
                            key: 'data',
                            type: 'bind',
                            hostPath: '/srv/game/data',
                            containerPath: '/data',
                        },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'shared' },
                ),
                ['/srv/game/data:/data:z'],
            );
        });

        it('builds read-only explicit bind mounts with SELinux relabeling', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        {
                            key: 'data',
                            type: 'bind',
                            hostPath: '/srv/game/data',
                            containerPath: '/data',
                            readOnly: true,
                        },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'shared' },
                ),
                ['/srv/game/data:/data:ro,z'],
            );
        });

        it('builds legacy mounts without type using SELinux relabeling', () => {
            assert.deepEqual(
                buildBinds(
                    [
                        {
                            key: 'data',
                            hostPath: '/srv/game/data',
                            containerPath: '/data',
                        },
                    ],
                    { selinuxEnabled: true, selinuxRelabel: 'private' },
                ),
                ['/srv/game/data:/data:Z'],
            );
        });
    });

    describe('buildSocketSecurityOpts', () => {
        it('returns label=disable when SELinux is enabled', () => {
            assert.deepEqual(buildSocketSecurityOpts(true), ['label=disable']);
        });

        it('returns undefined when SELinux is disabled', () => {
            assert.equal(buildSocketSecurityOpts(false), undefined);
        });
    });
});
