import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import {
    readNamedVolumeFile,
    writeNamedVolumeFile,
    mkdirNamedVolumeDir,
    touchNamedVolumeFile,
    renameNamedVolumePath,
    deleteNamedVolumePaths,
    copyHostFileIntoNamedVolume,
    statNamedVolumePath,
    copyNamedVolumeFileToHost,
    archiveNamedVolumeDirToHost,
    copyHostDirIntoNamedVolume,
} from '../volumeFileOps.js';

describe('readNamedVolumeFile', () => {
    it('decodes base64 UTF-8 with newlines/special chars and uses readOnly: true', async () => {
        const expected = 'hello world\nline 2: äöü 🎮\n"quotes" $HOME';
        const encoded = Buffer.from(expected, 'utf8').toString('base64').match(/.{1,12}/g)!.join('\n');
        let capturedSpec: any = null;

        const result = await readNamedVolumeFile({
            serverId: 7,
            image: 'ghcr.io/example/game:latest',
            mountKey: 'data',
            apiPath: '/configs/server.cfg',
            maxBytes: 1024,
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: encoded + '\n', stderr: '' };
            },
        });

        assert.equal(result.apiPath, '/configs/server.cfg');
        assert.equal(result.buffer.toString('utf8'), expected);
        assert.deepEqual(capturedSpec.entrypoint, []);
        assert.equal(capturedSpec.user, '0:0');
        assert.equal(capturedSpec.networkMode, 'none');
        assert.deepEqual(capturedSpec.mounts, [
            {
                key: 'data',
                type: 'volume',
                volumeName: 'gp-s7-data',
                hostPath: '',
                containerPath: '/src',
                readOnly: true,
            },
        ]);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 2], '/src/configs/server.cfg');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '1024');
    });

    it('maps container exit codes 21, 22, 23, 24 to 400/404/400/413', async () => {
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/link',
                    runOneShot: async () => ({ exitCode: 21, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message)
        );
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/missing.txt',
                    runOneShot: async () => ({ exitCode: 22, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 404 && /File not found/.test(err.message)
        );
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/dir',
                    runOneShot: async () => ({ exitCode: 23, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /not a file/.test(err.message)
        );
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/huge.bin',
                    runOneShot: async () => ({ exitCode: 24, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 413 && /too large/i.test(err.message)
        );
    });

    it('rejects path traversal and NUL bytes', async () => {
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/../../etc/passwd',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Invalid path/.test(err.message)
        );
        await assert.rejects(
            () =>
                readNamedVolumeFile({
                    serverId: 7,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/foo\0bar',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Invalid path/.test(err.message)
        );
    });
});

describe('writeNamedVolumeFile', () => {
    it('passes readOnly: false, mounts /in readOnly, writes temp content, cleans up temp dir, preserves in-place overwrite', async () => {
        let capturedSpec: any = null;
        let tempDirSeen = '';
        let tempContentSeen = '';

        await writeNamedVolumeFile({
            serverId: 9,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/server.properties',
            content: 'motd=Hello World\n',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                const inMount = spec.mounts.find((m) => m.containerPath === '/in');
                assert.ok(inMount, 'expected /in mount');
                assert.equal(inMount.readOnly, true);
                tempDirSeen = inMount.hostPath;
                tempContentSeen = await fs.readFile(`${tempDirSeen}/content`, 'utf8');
                const stat = await fs.stat(`${tempDirSeen}/content`);
                assert.equal(stat.mode & 0o777, 0o600);
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });

        assert.equal(tempContentSeen, 'motd=Hello World\n');
        assert.deepEqual(capturedSpec.entrypoint, []);
        assert.equal(capturedSpec.user, '0:0');
        assert.equal(capturedSpec.networkMode, 'none');

        const volMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/src');
        assert.equal(volMount.readOnly, false);
        assert.equal(volMount.volumeName, 'gp-s9-data');

        // Shell script overwrites in place to preserve ownership/permissions
        assert.match(capturedSpec.cmd[2], /cat \/in\/content > "\$p"/);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src/server.properties');

        // Temp directory must be removed after completion
        const exists = await fs.stat(tempDirSeen).then(() => true).catch(() => false);
        assert.equal(exists, false);
    });

    it('cleans up temp dir even when runOneShot fails', async () => {
        let tempDirSeen = '';
        await assert.rejects(
            () =>
                writeNamedVolumeFile({
                    serverId: 9,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/missing.txt',
                    content: 'x',
                    runOneShot: async (spec) => {
                        tempDirSeen = spec.mounts.find((m) => m.containerPath === '/in')!.hostPath;
                        return { exitCode: 22, stdout: '', stderr: '' };
                    },
                }),
            (err: any) => err.statusCode === 404
        );
        const exists = await fs.stat(tempDirSeen).then(() => true).catch(() => false);
        assert.equal(exists, false);
    });
});

describe('mkdirNamedVolumeDir', () => {
    it('creates directory with argv-passed parent and name', async () => {
        let capturedSpec: any = null;
        await mkdirNamedVolumeDir({
            serverId: 3,
            image: 'alpine',
            mountKey: 'data',
            basePath: '/worlds',
            name: 'nether',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });

        assert.equal(capturedSpec.mounts[0].readOnly, false);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 2], '/src/worlds');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], 'nether');
    });

    it('rejects invalid folder names', async () => {
        for (const bad of ['', 'a/b', 'a\\b', '..', 'a..b', 'bad\0name']) {
            await assert.rejects(
                () =>
                    mkdirNamedVolumeDir({
                        serverId: 3,
                        image: 'alpine',
                        mountKey: 'data',
                        basePath: '/',
                        name: bad,
                        runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                    }),
                (err: any) => err.statusCode === 400
            );
        }
    });
});

describe('touchNamedVolumeFile', () => {
    it('mounts /in readOnly, copies content, cleans up temp dir, and maps exit 25 to 409', async () => {
        let tempDirSeen = '';
        await assert.rejects(
            () =>
                touchNamedVolumeFile({
                    serverId: 4,
                    image: 'alpine',
                    mountKey: 'data',
                    basePath: '/configs',
                    name: 'exists.cfg',
                    content: 'abc',
                    runOneShot: async (spec) => {
                        const inMount = spec.mounts.find((m) => m.containerPath === '/in');
                        assert.ok(inMount);
                        assert.equal(inMount.readOnly, true);
                        tempDirSeen = inMount.hostPath;
                        assert.equal(spec.cmd[spec.cmd.length - 2], '/src/configs');
                        assert.equal(spec.cmd[spec.cmd.length - 1], 'exists.cfg');
                        return { exitCode: 25, stdout: '', stderr: '' };
                    },
                }),
            (err: any) => err.statusCode === 409 && /already exists/i.test(err.message)
        );
        const exists = await fs.stat(tempDirSeen).then(() => true).catch(() => false);
        assert.equal(exists, false);
    });
});

describe('renameNamedVolumePath', () => {
    it('rejects renaming mount root', async () => {
        await assert.rejects(
            () =>
                renameNamedVolumePath({
                    serverId: 4,
                    image: 'alpine',
                    mountKey: 'data',
                    fromPath: '/',
                    toPath: '/other',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400
        );
        await assert.rejects(
            () =>
                renameNamedVolumePath({
                    serverId: 4,
                    image: 'alpine',
                    mountKey: 'data',
                    fromPath: '/a',
                    toPath: '/',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400
        );
    });

    it('passes from and to via argv with readOnly: false', async () => {
        let capturedSpec: any = null;
        await renameNamedVolumePath({
            serverId: 4,
            image: 'alpine',
            mountKey: 'data',
            fromPath: '/old name.txt',
            toPath: '/sub/new name.txt',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        assert.equal(capturedSpec.mounts[0].readOnly, false);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 2], '/src/old name.txt');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src/sub/new name.txt');
    });
});

describe('deleteNamedVolumePaths', () => {
    it('rejects deleting mount root', async () => {
        await assert.rejects(
            () =>
                deleteNamedVolumePaths({
                    serverId: 4,
                    image: 'alpine',
                    mountKey: 'data',
                    paths: ['/ok.txt', '/'],
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Cannot delete mount root/.test(err.message)
        );
    });

    it('passes all paths via argv with readOnly: false', async () => {
        let capturedSpec: any = null;
        await deleteNamedVolumePaths({
            serverId: 4,
            image: 'alpine',
            mountKey: 'data',
            paths: ['/a.txt', '/dir/b.txt'],
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        assert.equal(capturedSpec.mounts[0].readOnly, false);
        assert.deepEqual(capturedSpec.cmd.slice(-2), ['/src/a.txt', '/src/dir/b.txt']);
    });
});

describe('copyHostFileIntoNamedVolume', () => {
    it('rejects mount root /', async () => {
        await assert.rejects(
            () =>
                copyHostFileIntoNamedVolume({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/',
                    hostFilePath: '/tmp/foo.txt',
                    overwrite: true,
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Cannot upload over mount root/.test(err.message)
        );
    });

    it('mounts host dirname :ro at /in, volume :rw at /src, passes overwrite and ownership via argv', async () => {
        let capturedSpec: any = null;
        await copyHostFileIntoNamedVolume({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/mods/cool mod.jar',
            hostFilePath: '/tmp/uploads/chunked-123.bin',
            overwrite: false,
            ownership: { uid: 1000, gid: 1001 },
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });

        assert.deepEqual(capturedSpec.entrypoint, []);
        assert.equal(capturedSpec.user, '0:0');
        assert.equal(capturedSpec.networkMode, 'none');

        const volMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/src');
        assert.equal(volMount.readOnly, false);
        assert.equal(volMount.volumeName, 'gp-s5-data');

        const inMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/in');
        assert.equal(inMount.readOnly, true);
        assert.equal(inMount.hostPath, '/tmp/uploads');

        assert.deepEqual(capturedSpec.cmd.slice(-5), [
            '/src/mods/cool mod.jar',
            'chunked-123.bin',
            '0',
            '1000',
            '1001',
        ]);
    });

    it('passes overwrite=1 and empty uid/gid when ownership omitted', async () => {
        let capturedSpec: any = null;
        await copyHostFileIntoNamedVolume({
            serverId: 5,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/a.txt',
            hostFilePath: '/tmp/x/a.txt',
            overwrite: true,
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        assert.deepEqual(capturedSpec.cmd.slice(-5), ['/src/a.txt', 'a.txt', '1', '', '']);
    });

    it('maps exit codes 21, 23, 25 to 400, 400, 409', async () => {
        await assert.rejects(
            () =>
                copyHostFileIntoNamedVolume({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/link',
                    hostFilePath: '/tmp/a',
                    overwrite: true,
                    runOneShot: async () => ({ exitCode: 21, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Symbolic links/.test(err.message)
        );
        await assert.rejects(
            () =>
                copyHostFileIntoNamedVolume({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/dir',
                    hostFilePath: '/tmp/a',
                    overwrite: true,
                    runOneShot: async () => ({ exitCode: 23, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400 && /Cannot overwrite directory/.test(err.message)
        );
        await assert.rejects(
            () =>
                copyHostFileIntoNamedVolume({
                    serverId: 5,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/exists.txt',
                    hostFilePath: '/tmp/a',
                    overwrite: false,
                    runOneShot: async () => ({ exitCode: 25, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 409 && /File already exists/.test(err.message)
        );
    });
});

describe('statNamedVolumePath', () => {
    it('parses file and dir output with readOnly volume mount', async () => {
        let capturedSpec: any = null;
        const fileRes = await statNamedVolumePath({
            serverId: 6,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/world/level.dat',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: 'f\t4096\n', stderr: '' };
            },
        });
        assert.deepEqual(fileRes, { apiPath: '/world/level.dat', type: 'file', size: 4096 });
        assert.equal(capturedSpec.mounts[0].readOnly, true);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src/world/level.dat');

        const dirRes = await statNamedVolumePath({
            serverId: 6,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/',
            runOneShot: async () => ({ exitCode: 0, stdout: 'd\t0\n', stderr: '' }),
        });
        assert.deepEqual(dirRes, { apiPath: '/', type: 'dir', size: 0 });
    });

    it('maps exit codes 21, 22, 23 to 400/404/400', async () => {
        for (const [exitCode, statusCode] of [[21, 400], [22, 404], [23, 400]] as const) {
            await assert.rejects(
                () =>
                    statNamedVolumePath({
                        serverId: 6,
                        image: 'alpine',
                        mountKey: 'data',
                        apiPath: '/x',
                        runOneShot: async () => ({ exitCode, stdout: '', stderr: '' }),
                    }),
                (err: any) => err.statusCode === statusCode
            );
        }
    });
});

describe('copyNamedVolumeFileToHost', () => {
    it('mounts volume :ro and destHostDir :rw at /out, passes path and destFileName via argv', async () => {
        let capturedSpec: any = null;
        await copyNamedVolumeFileToHost({
            serverId: 8,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/backups/world.zip',
            destHostDir: '/tmp/out-dir',
            destFileName: 'world.zip',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        const volMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/src');
        const outMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/out');
        assert.equal(volMount.readOnly, true);
        assert.equal(outMount.readOnly, false);
        assert.equal(outMount.hostPath, '/tmp/out-dir');
        assert.deepEqual(capturedSpec.cmd.slice(-2), ['/src/backups/world.zip', 'world.zip']);
    });

    it('rejects mount root and invalid destFileName', async () => {
        await assert.rejects(
            () =>
                copyNamedVolumeFileToHost({
                    serverId: 8,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/',
                    destHostDir: '/tmp/out',
                    destFileName: 'x',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400
        );
        await assert.rejects(
            () =>
                copyNamedVolumeFileToHost({
                    serverId: 8,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/a.txt',
                    destHostDir: '/tmp/out',
                    destFileName: '../evil',
                    runOneShot: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
                }),
            (err: any) => err.statusCode === 400
        );
    });
});

describe('archiveNamedVolumeDirToHost', () => {
    it('archives dir using tar -czf and returns format targz', async () => {
        let capturedSpec: any = null;
        const result = await archiveNamedVolumeDirToHost({
            serverId: 10,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/world',
            destHostDir: '/tmp/archive-out',
            destFileName: 'world',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        assert.deepEqual(result, { format: 'targz' });
        const volMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/src');
        const outMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/out');
        assert.equal(volMount.readOnly, true);
        assert.equal(outMount.readOnly, false);
        assert.equal(outMount.hostPath, '/tmp/archive-out');
        assert.match(capturedSpec.cmd[2], /tar -czf "\/out\/\$name\.tar\.gz" -C "\$p" \./);
        assert.deepEqual(capturedSpec.cmd.slice(-2), ['/src/world', 'world']);
    });

    it('maps exit codes 21, 22, 23 to 400/404/400', async () => {
        for (const [exitCode, statusCode] of [[21, 400], [22, 404], [23, 400]] as const) {
            await assert.rejects(
                () =>
                    archiveNamedVolumeDirToHost({
                        serverId: 10,
                        image: 'alpine',
                        mountKey: 'data',
                        apiPath: '/world',
                        destHostDir: '/tmp/out',
                        destFileName: 'world',
                        runOneShot: async () => ({ exitCode, stdout: '', stderr: '' }),
                    }),
                (err: any) => err.statusCode === statusCode
            );
        }
    });
});

describe('copyHostDirIntoNamedVolume', () => {
    it('mounts hostDir :ro at /in and volume :rw at /src, passes dest and ownership via argv', async () => {
        let capturedSpec: any = null;
        await copyHostDirIntoNamedVolume({
            serverId: 11,
            image: 'alpine',
            mountKey: 'data',
            destApiPath: '/extracted',
            hostDir: '/tmp/extract-123',
            ownership: { uid: 1000, gid: 1000 },
            runOneShot: async (spec) => {
                capturedSpec = spec;
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });
        const volMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/src');
        const inMount = capturedSpec.mounts.find((m: any) => m.containerPath === '/in');
        assert.equal(volMount.readOnly, false);
        assert.equal(inMount.readOnly, true);
        assert.equal(inMount.hostPath, '/tmp/extract-123');
        assert.deepEqual(capturedSpec.cmd.slice(-3), ['/src/extracted', '1000', '1000']);
        assert.match(capturedSpec.cmd[2], /cp -a \/in\/\. "\$dest"/);
    });

    it('maps exit codes 21, 22, 23 to 400/404/400', async () => {
        for (const [exitCode, statusCode] of [[21, 400], [22, 404], [23, 400]] as const) {
            await assert.rejects(
                () =>
                    copyHostDirIntoNamedVolume({
                        serverId: 11,
                        image: 'alpine',
                        mountKey: 'data',
                        destApiPath: '/extracted',
                        hostDir: '/tmp/extract-123',
                        runOneShot: async () => ({ exitCode, stdout: '', stderr: '' }),
                    }),
                (err: any) => err.statusCode === statusCode
            );
        }
    });
});
