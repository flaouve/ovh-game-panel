import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    parseVolumeListOutput,
    listNamedVolumeDirectory,
} from '../volumeFileListing.js';

describe('parseVolumeListOutput', () => {
    it('parses NUL-delimited records, sorts dirs first, and formats ISO timestamps', () => {
        const raw = [
            'f\t128\t1700000000.5\tzebra.txt',
            'd\t4096\t1700000100\talpha',
            'l\t12\t1700000200\tlink',
            'f\t64\t1700000050\tbeta.json',
            'd\t4096\t1700000300\t.',
            'd\t4096\t1700000300\t..',
            '',
        ].join('\0');

        const entries = parseVolumeListOutput(raw);
        assert.deepEqual(
            entries.map((e) => ({ name: e.name, type: e.type, size: e.size })),
            [
                { name: 'alpha', type: 'dir', size: 4096 },
                { name: 'beta.json', type: 'file', size: 64 },
                { name: 'link', type: 'symlink', size: 12 },
                { name: 'zebra.txt', type: 'file', size: 128 },
            ]
        );
        assert.equal(entries[0].modifiedAt, new Date(1700000100 * 1000).toISOString());
        assert.equal(entries[3].modifiedAt, new Date(Math.trunc(1700000000.5 * 1000)).toISOString());
    });

    it('preserves filenames with spaces and newlines safely', () => {
        const raw = 'f\t10\t1700000000\tmy save\nfile.dat\0';
        const entries = parseVolumeListOutput(raw);
        assert.equal(entries.length, 1);
        assert.equal(entries[0].name, 'my save\nfile.dat');
    });

    it('returns empty array for empty output', () => {
        assert.deepEqual(parseVolumeListOutput(''), []);
        assert.deepEqual(parseVolumeListOutput('\0\0'), []);
    });
});

describe('listNamedVolumeDirectory', () => {
    it('runs a read-only isolated one-shot container and parses entries', async () => {
        let capturedSpec: any = null;
        const result = await listNamedVolumeDirectory({
            serverId: 5,
            image: 'ghcr.io/example/game:latest',
            mountKey: 'data',
            apiPath: '/worlds/main',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return {
                    exitCode: 0,
                    stdout: 'f\t42\t1700000000\tlevel.dat\0d\t4096\t1700000000\tregion\0',
                    stderr: '',
                };
            },
        });

        assert.equal(result.apiPath, '/worlds/main');
        assert.deepEqual(
            result.entries.map((e) => e.name),
            ['region', 'level.dat']
        );
        assert.deepEqual(capturedSpec.entrypoint, []);
        assert.equal(capturedSpec.user, '0:0');
        assert.equal(capturedSpec.networkMode, 'none');
        assert.deepEqual(capturedSpec.mounts, [
            {
                key: 'data',
                type: 'volume',
                volumeName: 'gp-s5-data',
                hostPath: '',
                containerPath: '/src',
                readOnly: true,
            },
        ]);
        // Target path passed as argv parameter, never interpolated into shell script
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 2], '/src/worlds/main');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src');
        assert.match(capturedSpec.cmd[2], /while \[ "\$cur" != "\$root" \]/);
        assert.match(capturedSpec.cmd[2], /\[ -L "\$cur" \] && exit 21/);
    });

    it('rejects path traversal and NUL bytes', async () => {
        await assert.rejects(
            () =>
                listNamedVolumeDirectory({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/../../etc',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            /Invalid path/
        );

        await assert.rejects(
            () =>
                listNamedVolumeDirectory({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/foo\0bar',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            /Invalid path/
        );
    });

    it('maps container exit codes 21, 22, 23 to 400/404/400', async () => {
        await assert.rejects(
            () =>
                listNamedVolumeDirectory({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/link',
                    runOneShot: async () => ({ exitCode: 21, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message)
        );
        await assert.rejects(
            () =>
                listNamedVolumeDirectory({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/missing',
                    runOneShot: async () => ({ exitCode: 22, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 404 && /Path not found/.test(err.message)
        );
        await assert.rejects(
            () =>
                listNamedVolumeDirectory({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/file.txt',
                    runOneShot: async () => ({ exitCode: 23, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /not a directory/.test(err.message)
        );
    });

    it('uses execInContainer fast path (not runOneShot) when container is running with valid containerPath', async () => {
        let oneShotCalled = false;
        let capturedExec: { containerId: string; cmd: string[]; opts?: { user?: string } } | null = null;

        const result = await listNamedVolumeDirectory({
            serverId: 5,
            image: 'ghcr.io/example/game:latest',
            mountKey: 'data',
            apiPath: '/worlds/main',
            containerId: 'abc123def456',
            containerStatus: 'running',
            containerPath: '/data/',
            execInContainer: async (containerId, cmd, opts) => {
                capturedExec = { containerId, cmd, opts };
                return {
                    exitCode: 0,
                    stdout: 'f\t42\t1700000000\tlevel.dat\0d\t4096\t1700000000\tregion\0',
                    stderr: '',
                };
            },
            runOneShot: async () => {
                oneShotCalled = true;
                throw new Error('runOneShot should not be called');
            },
        });

        assert.equal(oneShotCalled, false);
        assert.equal(result.apiPath, '/worlds/main');
        assert.deepEqual(
            result.entries.map((e) => e.name),
            ['region', 'level.dat']
        );
        assert.ok(capturedExec);
        assert.equal(capturedExec!.containerId, 'abc123def456');
        assert.deepEqual(capturedExec!.opts, { user: '0:0' });
        assert.equal(capturedExec!.cmd[0], 'sh');
        assert.equal(capturedExec!.cmd[1], '-c');
        assert.equal(capturedExec!.cmd[3], '--');
        assert.equal(capturedExec!.cmd[4], '/data/worlds/main');
        assert.equal(capturedExec!.cmd[5], '/data');
        assert.match(capturedExec!.cmd[2], /case "\$p" in "\$root"\|"\$root"\/\*\) ;; \*\) exit 21 ;; esac/);
        assert.match(capturedExec!.cmd[2], /\[ -L "\$cur" \] && exit 21/);
    });

    it('joins root containerPath and root apiPath correctly in execInContainer fast path', async () => {
        const seenTargets: string[] = [];
        const execFn = async (_cid: string, cmd: string[]) => {
            seenTargets.push(cmd[cmd.length - 2]);
            return { exitCode: 0, stdout: '', stderr: '' };
        };

        await listNamedVolumeDirectory({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/',
            containerId: 'cid1',
            containerStatus: 'running',
            containerPath: '/data///',
            execInContainer: execFn,
            runOneShot: async () => {
                throw new Error('runOneShot should not be called');
            },
        });

        await listNamedVolumeDirectory({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/sub',
            containerId: 'cid1',
            containerStatus: 'running',
            containerPath: '/',
            execInContainer: execFn,
            runOneShot: async () => {
                throw new Error('runOneShot should not be called');
            },
        });

        assert.deepEqual(seenTargets, ['/data', '/sub']);
    });

    it('falls back to runOneShot when container is not running or containerId is null', async () => {
        for (const [containerId, containerStatus] of [
            ['cid1', 'exited'],
            ['cid1', 'created'],
            [null, 'running'],
            ['   ', 'running'],
        ] as const) {
            let execCalled = false;
            let oneShotCalled = false;

            const result = await listNamedVolumeDirectory({
                serverId: 5,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/',
                containerId,
                containerStatus,
                containerPath: '/data',
                execInContainer: async () => {
                    execCalled = true;
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
                runOneShot: async () => {
                    oneShotCalled = true;
                    return { exitCode: 0, stdout: 'f\t1\t1700000000\ta.txt\0', stderr: '' };
                },
            });

            assert.equal(execCalled, false);
            assert.equal(oneShotCalled, true);
            assert.equal(result.entries.length, 1);
        }
    });

    it('falls back to runOneShot when execInContainer throws', async () => {
        let oneShotCalled = false;
        const result = await listNamedVolumeDirectory({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/cfg',
            containerId: 'cid1',
            containerStatus: 'running',
            containerPath: '/data',
            execInContainer: async () => {
                throw new Error('container stopped');
            },
            runOneShot: async () => {
                oneShotCalled = true;
                return { exitCode: 0, stdout: 'f\t10\t1700000000\tserver.cfg\0', stderr: '' };
            },
        });

        assert.equal(oneShotCalled, true);
        assert.deepEqual(
            result.entries.map((e) => e.name),
            ['server.cfg']
        );
    });

    it('falls back to runOneShot when execInContainer returns an unexpected exit code', async () => {
        let oneShotCalled = false;
        const result = await listNamedVolumeDirectory({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/cfg',
            containerId: 'cid1',
            containerStatus: 'running',
            containerPath: '/data',
            execInContainer: async () => ({ exitCode: 127, stdout: '', stderr: 'sh: not found' }),
            runOneShot: async () => {
                oneShotCalled = true;
                return { exitCode: 0, stdout: 'f\t10\t1700000000\tfallback.cfg\0', stderr: '' };
            },
        });

        assert.equal(oneShotCalled, true);
        assert.deepEqual(
            result.entries.map((e) => e.name),
            ['fallback.cfg']
        );
    });

    it('does not fall back on domain exit codes 21, 22, 23 from execInContainer', async () => {
        for (const [exitCode, statusCode, pattern] of [
            [21, 400, /Symbolic links/],
            [22, 404, /Path not found/],
            [23, 400, /not a directory/],
        ] as const) {
            let oneShotCalled = false;
            await assert.rejects(
                () =>
                    listNamedVolumeDirectory({
                        serverId: 5,
                        image: 'alpine',
                        mountKey: 'data',
                        apiPath: '/target',
                        containerId: 'cid1',
                        containerStatus: 'running',
                        containerPath: '/data',
                        execInContainer: async () => ({ exitCode, stdout: '', stderr: '' }),
                        runOneShot: async () => {
                            oneShotCalled = true;
                            return { exitCode: 0, stdout: '', stderr: '' };
                        },
                    }),
                (err: any) => err.statusCode === statusCode && pattern.test(err.message)
            );
            assert.equal(oneShotCalled, false);
        }
    });

    it('skips execInContainer and falls back to runOneShot when containerPath is invalid', async () => {
        for (const badPath of ['relative/path', '/data/../etc', '/data\0bad', '/data\nbad', '/data\rbad', '']) {
            let execCalled = false;
            let oneShotCalled = false;

            await listNamedVolumeDirectory({
                serverId: 5,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/',
                containerId: 'cid1',
                containerStatus: 'running',
                containerPath: badPath,
                execInContainer: async () => {
                    execCalled = true;
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
                runOneShot: async () => {
                    oneShotCalled = true;
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assert.equal(execCalled, false, `expected exec skipped for containerPath=${JSON.stringify(badPath)}`);
            assert.equal(oneShotCalled, true, `expected fallback for containerPath=${JSON.stringify(badPath)}`);
        }
    });
});
