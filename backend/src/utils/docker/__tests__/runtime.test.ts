import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    parseContainerRuntimeMode,
    parseSelinuxMode,
    parseSelinuxRelabelMode,
    detectRuntimeFromMetadata,
    detectSelinuxFromInfo,
    resolveSelinuxEnabled,
    normalizeImageReference,
    getCachedRuntime,
    getCachedSelinuxEnabled,
    initRuntimeDetection,
} from '../runtime.js';

describe('docker runtime & SELinux helpers', () => {
    describe('parseContainerRuntimeMode', () => {
        it('returns auto for undefined, empty, or unknown values', () => {
            assert.equal(parseContainerRuntimeMode(undefined), 'auto');
            assert.equal(parseContainerRuntimeMode(''), 'auto');
            assert.equal(parseContainerRuntimeMode('   '), 'auto');
            assert.equal(parseContainerRuntimeMode('containerd'), 'auto');
            assert.equal(parseContainerRuntimeMode('auto'), 'auto');
            assert.equal(parseContainerRuntimeMode('AUTO'), 'auto');
        });

        it('parses docker and podman case-insensitively with whitespace trimmed', () => {
            assert.equal(parseContainerRuntimeMode('docker'), 'docker');
            assert.equal(parseContainerRuntimeMode('DOCKER'), 'docker');
            assert.equal(parseContainerRuntimeMode('  Docker  '), 'docker');
            assert.equal(parseContainerRuntimeMode('podman'), 'podman');
            assert.equal(parseContainerRuntimeMode('PODMAN'), 'podman');
            assert.equal(parseContainerRuntimeMode(' Podman '), 'podman');
        });
    });

    describe('parseSelinuxMode', () => {
        it('returns auto for undefined, empty, or unknown values', () => {
            assert.equal(parseSelinuxMode(undefined), 'auto');
            assert.equal(parseSelinuxMode(''), 'auto');
            assert.equal(parseSelinuxMode('   '), 'auto');
            assert.equal(parseSelinuxMode('permissive'), 'auto');
            assert.equal(parseSelinuxMode('auto'), 'auto');
        });

        it('parses enabled and disabled case-insensitively', () => {
            assert.equal(parseSelinuxMode('enabled'), 'enabled');
            assert.equal(parseSelinuxMode('ENABLED'), 'enabled');
            assert.equal(parseSelinuxMode(' enabled '), 'enabled');
            assert.equal(parseSelinuxMode('disabled'), 'disabled');
            assert.equal(parseSelinuxMode('DISABLED'), 'disabled');
            assert.equal(parseSelinuxMode(' Disabled '), 'disabled');
        });
    });

    describe('parseSelinuxRelabelMode', () => {
        it('returns shared for undefined, empty, unknown, shared, or z', () => {
            assert.equal(parseSelinuxRelabelMode(undefined), 'shared');
            assert.equal(parseSelinuxRelabelMode(''), 'shared');
            assert.equal(parseSelinuxRelabelMode('   '), 'shared');
            assert.equal(parseSelinuxRelabelMode('unknown'), 'shared');
            assert.equal(parseSelinuxRelabelMode('shared'), 'shared');
            assert.equal(parseSelinuxRelabelMode('SHARED'), 'shared');
            assert.equal(parseSelinuxRelabelMode('z'), 'shared');
        });

        it('returns private for private (case-insensitive) or Z', () => {
            assert.equal(parseSelinuxRelabelMode('private'), 'private');
            assert.equal(parseSelinuxRelabelMode('PRIVATE'), 'private');
            assert.equal(parseSelinuxRelabelMode(' Private '), 'private');
            assert.equal(parseSelinuxRelabelMode('Z'), 'private');
        });
    });

    describe('detectRuntimeFromMetadata', () => {
        it('detects podman from Platform.Name', () => {
            assert.equal(
                detectRuntimeFromMetadata({
                    versionInfo: { Platform: { Name: 'Podman Engine' } },
                }),
                'podman'
            );
        });

        it('detects podman from Components', () => {
            assert.equal(
                detectRuntimeFromMetadata({
                    versionInfo: { Components: [{ Name: 'Podman Engine' }] },
                }),
                'podman'
            );
        });

        it('detects podman from socketPath', () => {
            assert.equal(
                detectRuntimeFromMetadata({
                    socketPath: '/run/podman/podman.sock',
                }),
                'podman'
            );
            assert.equal(
                detectRuntimeFromMetadata({
                    socketPath: '/run/user/1000/podman/podman.sock',
                }),
                'podman'
            );
        });

        it('detects podman from daemonInfo when present', () => {
            assert.equal(
                detectRuntimeFromMetadata({
                    daemonInfo: { OperatingSystem: 'Fedora Linux (Podman)' },
                }),
                'podman'
            );
        });

        it('defaults to docker when metadata indicates Docker or is empty', () => {
            assert.equal(detectRuntimeFromMetadata({}), 'docker');
            assert.equal(
                detectRuntimeFromMetadata({
                    socketPath: '/var/run/docker.sock',
                    versionInfo: {
                        Platform: { Name: 'Docker Engine - Community' },
                        Components: [{ Name: 'Engine' }],
                    },
                    daemonInfo: { OperatingSystem: 'Ubuntu 22.04 LTS', ServerVersion: '26.1.0' },
                }),
                'docker'
            );
        });
    });

    describe('detectSelinuxFromInfo', () => {
        it('returns true when SecurityOptions includes name=selinux', () => {
            assert.equal(detectSelinuxFromInfo(['name=selinux']), true);
            assert.equal(detectSelinuxFromInfo(['foo=bar,name=selinux']), true);
            assert.equal(
                detectSelinuxFromInfo(['name=seccomp,profile=default', 'name=selinux']),
                true
            );
            assert.equal(detectSelinuxFromInfo(['name=SELinux']), true);
        });

        it('returns false for selinux=disabled or non-matching SecurityOptions', () => {
            assert.equal(detectSelinuxFromInfo(['name=selinux=disabled']), false);
            assert.equal(detectSelinuxFromInfo(['selinux=disabled']), false);
            assert.equal(detectSelinuxFromInfo(['name=apparmor']), false);
            assert.equal(detectSelinuxFromInfo([]), false);
            assert.equal(detectSelinuxFromInfo(undefined), false);
        });
    });

    describe('resolveSelinuxEnabled', () => {
        it('honors explicit enabled and disabled modes', () => {
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'enabled',
                    enforceFileValue: '0',
                    securityOptions: ['name=apparmor'],
                }),
                true
            );
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'disabled',
                    enforceFileValue: '1',
                    securityOptions: ['name=selinux'],
                }),
                false
            );
        });

        it('checks enforceFileValue === 1 first in auto mode, then securityOptions, else false', () => {
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'auto',
                    enforceFileValue: '1',
                    securityOptions: [],
                }),
                true
            );
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'auto',
                    enforceFileValue: '1\n',
                }),
                true
            );
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'auto',
                    enforceFileValue: null,
                    securityOptions: ['name=seccomp,profile=default', 'name=selinux'],
                }),
                true
            );
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'auto',
                    enforceFileValue: null,
                    securityOptions: ['name=apparmor'],
                }),
                false
            );
            assert.equal(
                resolveSelinuxEnabled({
                    mode: 'auto',
                    enforceFileValue: null,
                }),
                false
            );
        });
    });

    describe('normalizeImageReference', () => {
        it('leaves all images untouched for docker runtime', () => {
            assert.equal(normalizeImageReference('ubuntu:22.04', 'docker'), 'ubuntu:22.04');
            assert.equal(
                normalizeImageReference('ovhcom/gamepanel-updater:1.6.0', 'docker'),
                'ovhcom/gamepanel-updater:1.6.0'
            );
            assert.equal(normalizeImageReference('ghcr.io/foo/bar:1', 'docker'), 'ghcr.io/foo/bar:1');
        });

        it('prefixes unqualified images with docker.io on podman', () => {
            assert.equal(
                normalizeImageReference('ubuntu:22.04', 'podman'),
                'docker.io/library/ubuntu:22.04'
            );
            assert.equal(
                normalizeImageReference('alpine', 'podman'),
                'docker.io/library/alpine'
            );
            assert.equal(
                normalizeImageReference('ovhcom/gamepanel-updater:1.6.0', 'podman'),
                'docker.io/ovhcom/gamepanel-updater:1.6.0'
            );
            assert.equal(
                normalizeImageReference('alpine@sha256:0123456789abcdef', 'podman'),
                'docker.io/library/alpine@sha256:0123456789abcdef'
            );
            assert.equal(
                normalizeImageReference('library/ubuntu:22.04', 'podman'),
                'docker.io/library/ubuntu:22.04'
            );
        });

        it('leaves already-qualified images unchanged on podman', () => {
            assert.equal(
                normalizeImageReference('ghcr.io/foo/bar:1', 'podman'),
                'ghcr.io/foo/bar:1'
            );
            assert.equal(
                normalizeImageReference('quay.io/org/img:latest', 'podman'),
                'quay.io/org/img:latest'
            );
            assert.equal(
                normalizeImageReference('localhost:5000/myimg:dev', 'podman'),
                'localhost:5000/myimg:dev'
            );
            assert.equal(
                normalizeImageReference('localhost/myimg:dev', 'podman'),
                'localhost/myimg:dev'
            );
            assert.equal(
                normalizeImageReference('docker.io/library/alpine:3', 'podman'),
                'docker.io/library/alpine:3'
            );
        });
    });

    describe('initRuntimeDetection and cached getters', () => {
        it('detects podman and selinux via probe without requiring env vars and caches result', async () => {
            const result = await initRuntimeDetection({
                getVersion: async () => ({ Platform: { Name: 'Podman Engine' } }),
                getInfo: async () => ({ SecurityOptions: ['name=selinux'] }),
                readEnforce: () => null,
            });

            assert.deepEqual(result, { runtime: 'podman', selinuxEnabled: true });
            assert.equal(getCachedRuntime(), 'podman');
            assert.equal(getCachedSelinuxEnabled(), true);
        });

        it('falls back safely when probe methods reject', async () => {
            const result = await initRuntimeDetection({
                getVersion: async () => {
                    throw new Error('socket unavailable');
                },
                getInfo: async () => {
                    throw new Error('socket unavailable');
                },
                readEnforce: () => null,
            });

            assert.deepEqual(result, { runtime: 'docker', selinuxEnabled: false });
            assert.equal(getCachedRuntime(), 'docker');
            assert.equal(getCachedSelinuxEnabled(), false);
        });
    });
});
