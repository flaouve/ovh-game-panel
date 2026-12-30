import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import tar from 'tar-stream';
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

interface ExtractedTarEntry {
    name: string;
    type: string;
    mode: number;
    content: Buffer;
}

async function unpackTarStream(stream: NodeJS.ReadableStream): Promise<ExtractedTarEntry[]> {
    const extract = tar.extract();
    const entries: ExtractedTarEntry[] = [];

    extract.on('entry', (header, entryStream, next) => {
        const chunks: Buffer[] = [];
        entryStream.on('data', (chunk: Buffer) => chunks.push(chunk));
        entryStream.on('end', () => {
            entries.push({
                name: header.name,
                type: header.type ?? 'file',
                mode: header.mode ?? 0,
                content: Buffer.concat(chunks),
            });
            next();
        });
        entryStream.resume();
    });

    await pipeline(stream, extract);
    return entries;
}

function makeSingleFileTarStream(entryName: string, content: Buffer): NodeJS.ReadableStream {
    const pack = tar.pack();
    pack.entry({ name: entryName, size: content.length, mode: 0o644 }, content);
    pack.finalize();
    return pack;
}

function assertOnlyVolumeMount(spec: any, expectedReadOnly: boolean, expectedVolumeName?: string) {
    assert.equal(spec.mounts.length, 1, 'expected exactly one mount (no bind mounts)');
    assert.equal(spec.mounts[0].type, 'volume', 'expected only a named volume mount');
    assert.equal(spec.mounts[0].containerPath, '/src');
    assert.equal(spec.mounts[0].readOnly, expectedReadOnly);
    if (expectedVolumeName) {
        assert.equal(spec.mounts[0].volumeName, expectedVolumeName);
    }
}

async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
    try {
        return await fn(dir);
    } finally {
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
}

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
        assertOnlyVolumeMount(capturedSpec, true, 'gp-s7-data');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 3], '/src/configs/server.cfg');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 2], '1024');
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src');
        assert.match(capturedSpec.cmd[2], /while \[ "\$cur" != "\$root" \]/);
        assert.match(capturedSpec.cmd[2], /\[ -L "\$cur" \] && exit 21/);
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

    it('uses execInContainer fast path (not runOneShot) when container is running with valid containerPath', async () => {
        const expected = 'fast read content\nline 2 🎮';
        const encoded = Buffer.from(expected, 'utf8').toString('base64');
        let oneShotCalled = false;
        let capturedExec: { containerId: string; cmd: string[]; opts?: { user?: string } } | null = null;

        const result = await readNamedVolumeFile({
            serverId: 7,
            image: 'ghcr.io/example/game:latest',
            mountKey: 'data',
            apiPath: '/configs/server.cfg',
            maxBytes: 2048,
            containerId: 'live-container-7',
            containerStatus: 'running',
            containerPath: '/data/',
            execInContainer: async (containerId, cmd, opts) => {
                capturedExec = { containerId, cmd, opts };
                return { exitCode: 0, stdout: encoded + '\n', stderr: '' };
            },
            runOneShot: async () => {
                oneShotCalled = true;
                throw new Error('runOneShot should not be called');
            },
        });

        assert.equal(oneShotCalled, false);
        assert.equal(result.apiPath, '/configs/server.cfg');
        assert.equal(result.buffer.toString('utf8'), expected);
        assert.ok(capturedExec);
        assert.equal(capturedExec!.containerId, 'live-container-7');
        assert.deepEqual(capturedExec!.opts, { user: '0:0' });
        assert.equal(capturedExec!.cmd[0], 'sh');
        assert.equal(capturedExec!.cmd[1], '-c');
        assert.equal(capturedExec!.cmd[3], '--');
        assert.equal(capturedExec!.cmd[4], '/data/configs/server.cfg');
        assert.equal(capturedExec!.cmd[5], '2048');
        assert.equal(capturedExec!.cmd[6], '/data');
        assert.match(capturedExec!.cmd[2], /case "\$p" in "\$root"\|"\$root"\/\*\) ;; \*\) exit 21 ;; esac/);
        assert.match(capturedExec!.cmd[2], /\[ -L "\$cur" \] && exit 21/);
    });

    it('falls back to runOneShot when container is not running or containerId is null', async () => {
        for (const [containerId, containerStatus] of [
            ['cid7', 'exited'],
            [null, 'running'],
            ['', 'running'],
        ] as const) {
            let execCalled = false;
            let oneShotCalled = false;
            const result = await readNamedVolumeFile({
                serverId: 7,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/a.txt',
                containerId,
                containerStatus,
                containerPath: '/data',
                execInContainer: async () => {
                    execCalled = true;
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
                runOneShot: async () => {
                    oneShotCalled = true;
                    return { exitCode: 0, stdout: Buffer.from('ok').toString('base64'), stderr: '' };
                },
            });

            assert.equal(execCalled, false);
            assert.equal(oneShotCalled, true);
            assert.equal(result.buffer.toString('utf8'), 'ok');
        }
    });

    it('falls back to runOneShot when execInContainer throws', async () => {
        let oneShotCalled = false;
        const result = await readNamedVolumeFile({
            serverId: 7,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/a.txt',
            containerId: 'cid7',
            containerStatus: 'running',
            containerPath: '/data',
            execInContainer: async () => {
                throw new Error('exec failed');
            },
            runOneShot: async () => {
                oneShotCalled = true;
                return { exitCode: 0, stdout: Buffer.from('fallback').toString('base64'), stderr: '' };
            },
        });

        assert.equal(oneShotCalled, true);
        assert.equal(result.buffer.toString('utf8'), 'fallback');
    });

    it('falls back to runOneShot when execInContainer returns an unexpected exit code', async () => {
        let oneShotCalled = false;
        const result = await readNamedVolumeFile({
            serverId: 7,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/a.txt',
            containerId: 'cid7',
            containerStatus: 'running',
            containerPath: '/data',
            execInContainer: async () => ({ exitCode: 127, stdout: '', stderr: 'not found' }),
            runOneShot: async () => {
                oneShotCalled = true;
                return { exitCode: 0, stdout: Buffer.from('fallback2').toString('base64'), stderr: '' };
            },
        });

        assert.equal(oneShotCalled, true);
        assert.equal(result.buffer.toString('utf8'), 'fallback2');
    });

    it('does not fall back on domain exit codes 21, 22, 23, 24 from execInContainer', async () => {
        for (const [exitCode, statusCode, pattern] of [
            [21, 400, /Symbolic links/],
            [22, 404, /File not found/],
            [23, 400, /not a file/],
            [24, 413, /too large/i],
        ] as const) {
            let oneShotCalled = false;
            await assert.rejects(
                () =>
                    readNamedVolumeFile({
                        serverId: 7,
                        image: 'alpine',
                        mountKey: 'data',
                        apiPath: '/target',
                        containerId: 'cid7',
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
        for (const badPath of ['relative', '/data/../etc', '/data\0bad', '/data\nbad', '/data\rbad']) {
            let execCalled = false;
            let oneShotCalled = false;

            await readNamedVolumeFile({
                serverId: 7,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/a.txt',
                containerId: 'cid7',
                containerStatus: 'running',
                containerPath: badPath,
                execInContainer: async () => {
                    execCalled = true;
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
                runOneShot: async () => {
                    oneShotCalled = true;
                    return { exitCode: 0, stdout: Buffer.from('ok').toString('base64'), stderr: '' };
                },
            });

            assert.equal(execCalled, false);
            assert.equal(oneShotCalled, true);
        }
    });
});

describe('writeNamedVolumeFile', () => {
    it('streams content via inputArchives tar with only a volume mount and preserves in-place overwrite', async () => {
        let capturedSpec: any = null;
        let entries: ExtractedTarEntry[] = [];

        await writeNamedVolumeFile({
            serverId: 9,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/server.properties',
            content: 'motd=Hello World\n',
            runOneShot: async (spec) => {
                capturedSpec = spec;
                assert.equal(spec.inputArchives?.length, 1);
                assert.equal(spec.inputArchives![0].path, '/tmp');
                entries = await unpackTarStream(spec.inputArchives![0].stream);
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });

        assert.deepEqual(capturedSpec.entrypoint, []);
        assert.equal(capturedSpec.user, '0:0');
        assert.equal(capturedSpec.networkMode, 'none');
        assertOnlyVolumeMount(capturedSpec, false, 'gp-s9-data');

        assert.equal(entries.length, 1);
        assert.equal(entries[0].name, 'gp-in/content');
        assert.equal(entries[0].mode & 0o777, 0o600);
        assert.equal(entries[0].content.toString('utf8'), 'motd=Hello World\n');

        // Shell script overwrites in place from /tmp/gp-in/content to preserve ownership/permissions
        assert.match(capturedSpec.cmd[2], /cat \/tmp\/gp-in\/content > "\$p"/);
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src/server.properties');
    });

    it('roundtrips UTF-8 content accurately from writeNamedVolumeFile to readNamedVolumeFile', async () => {
        const store = new Map<string, Buffer>();
        const payload = 'türkçe-satır-1\nline=2 "quoted"\nemoji=🎮\n';

        await writeNamedVolumeFile({
            serverId: 9,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/cfg/test.txt',
            content: payload,
            runOneShot: async (spec) => {
                const entries = await unpackTarStream(spec.inputArchives![0].stream);
                const target = spec.cmd[spec.cmd.length - 1];
                store.set(target, entries[0].content);
                return { exitCode: 0, stdout: '', stderr: '' };
            },
        });

        const readBack = await readNamedVolumeFile({
            serverId: 9,
            image: 'alpine',
            mountKey: 'data',
            apiPath: '/cfg/test.txt',
            runOneShot: async (spec) => {
                const target = spec.cmd[spec.cmd.length - 3];
                const buf = store.get(target);
                if (!buf) return { exitCode: 22, stdout: '', stderr: '' };
                return { exitCode: 0, stdout: buf.toString('base64'), stderr: '' };
            },
        });

        assert.equal(readBack.apiPath, '/cfg/test.txt');
        assert.equal(readBack.buffer.toString('utf8'), payload);
    });

    it('maps exit code 22 to 404', async () => {
        await assert.rejects(
            () =>
                writeNamedVolumeFile({
                    serverId: 9,
                    image: 'alpine',
                    mountKey: 'data',
                    apiPath: '/missing.txt',
                    content: 'x',
                    runOneShot: async (spec) => {
                        await unpackTarStream(spec.inputArchives![0].stream);
                        return { exitCode: 22, stdout: '', stderr: '' };
                    },
                }),
            (err: any) => err.statusCode === 404
        );
    });
});

describe('mkdirNamedVolumeDir', () => {
    it('creates directory with argv-passed parent and name and only a volume mount', async () => {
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

        assertOnlyVolumeMount(capturedSpec, false, 'gp-s3-data');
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
    it('streams content via inputArchives tar, uses only a volume mount, and maps exit 25 to 409', async () => {
        let capturedSpec: any = null;
        let entries: ExtractedTarEntry[] = [];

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
                        capturedSpec = spec;
                        assert.equal(spec.inputArchives?.length, 1);
                        assert.equal(spec.inputArchives![0].path, '/tmp');
                        entries = await unpackTarStream(spec.inputArchives![0].stream);
                        assert.equal(spec.cmd[spec.cmd.length - 2], '/src/configs');
                        assert.equal(spec.cmd[spec.cmd.length - 1], 'exists.cfg');
                        return { exitCode: 25, stdout: '', stderr: '' };
                    },
                }),
            (err: any) => err.statusCode === 409 && /already exists/i.test(err.message)
        );

        assertOnlyVolumeMount(capturedSpec, false, 'gp-s4-data');
        assert.equal(entries.length, 1);
        assert.equal(entries[0].name, 'gp-in/content');
        assert.equal(entries[0].mode & 0o777, 0o600);
        assert.equal(entries[0].content.toString('utf8'), 'abc');
        assert.match(capturedSpec.cmd[2], /cp \/tmp\/gp-in\/content "\$target"/);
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

    it('passes from and to via argv with only a readOnly: false volume mount', async () => {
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
        assertOnlyVolumeMount(capturedSpec, false, 'gp-s4-data');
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

    it('passes all paths via argv with only a readOnly: false volume mount', async () => {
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
        assertOnlyVolumeMount(capturedSpec, false, 'gp-s4-data');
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

    it('streams host file via inputArchives tar with only a volume mount and passes overwrite/ownership via argv', async () => {
        await withTempDir('gp-vol-test-up-', async (tempDir) => {
            const hostFilePath = path.join(tempDir, 'chunked-123.bin');
            const payload = Buffer.from('binary-ish upload data\x00\xff\n', 'latin1');
            await fs.writeFile(hostFilePath, payload);

            let capturedSpec: any = null;
            let entries: ExtractedTarEntry[] = [];

            await copyHostFileIntoNamedVolume({
                serverId: 5,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/mods/cool mod.jar',
                hostFilePath,
                overwrite: false,
                ownership: { uid: 1000, gid: 1001 },
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    assert.equal(spec.inputArchives?.length, 1);
                    assert.equal(spec.inputArchives![0].path, '/tmp');
                    entries = await unpackTarStream(spec.inputArchives![0].stream);
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assert.deepEqual(capturedSpec.entrypoint, []);
            assert.equal(capturedSpec.user, '0:0');
            assert.equal(capturedSpec.networkMode, 'none');
            assertOnlyVolumeMount(capturedSpec, false, 'gp-s5-data');

            assert.equal(entries.length, 1);
            assert.equal(entries[0].name, 'gp-in/chunked-123.bin');
            assert.deepEqual(entries[0].content, payload);

            assert.match(capturedSpec.cmd[2], /cp -- "\/tmp\/gp-in\/\$base" "\$target"/);
            assert.deepEqual(capturedSpec.cmd.slice(-5), [
                '/src/mods/cool mod.jar',
                'chunked-123.bin',
                '0',
                '1000',
                '1001',
            ]);
        });
    });

    it('passes overwrite=1 and empty uid/gid when ownership omitted', async () => {
        await withTempDir('gp-vol-test-up2-', async (tempDir) => {
            const hostFilePath = path.join(tempDir, 'a.txt');
            await fs.writeFile(hostFilePath, 'hello');

            let capturedSpec: any = null;
            await copyHostFileIntoNamedVolume({
                serverId: 5,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/a.txt',
                hostFilePath,
                overwrite: true,
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    await unpackTarStream(spec.inputArchives![0].stream);
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });
            assertOnlyVolumeMount(capturedSpec, false, 'gp-s5-data');
            assert.deepEqual(capturedSpec.cmd.slice(-5), ['/src/a.txt', 'a.txt', '1', '', '']);
        });
    });

    it('maps exit codes 21, 23, 25 to 400, 400, 409', async () => {
        await withTempDir('gp-vol-test-err-', async (tempDir) => {
            const hostFilePath = path.join(tempDir, 'a');
            await fs.writeFile(hostFilePath, 'data');

            await assert.rejects(
                () =>
                    copyHostFileIntoNamedVolume({
                        serverId: 5,
                        image: 'alpine',
                        mountKey: 'data',
                        apiPath: '/link',
                        hostFilePath,
                        overwrite: true,
                        runOneShot: async (spec) => {
                            await unpackTarStream(spec.inputArchives![0].stream);
                            return { exitCode: 21, stdout: '', stderr: '' };
                        },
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
                        hostFilePath,
                        overwrite: true,
                        runOneShot: async (spec) => {
                            await unpackTarStream(spec.inputArchives![0].stream);
                            return { exitCode: 23, stdout: '', stderr: '' };
                        },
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
                        hostFilePath,
                        overwrite: false,
                        runOneShot: async (spec) => {
                            await unpackTarStream(spec.inputArchives![0].stream);
                            return { exitCode: 25, stdout: '', stderr: '' };
                        },
                    }),
                (err: any) => err.statusCode === 409 && /File already exists/.test(err.message)
            );
        });
    });
});

describe('statNamedVolumePath', () => {
    it('parses file and dir output with only a readOnly volume mount', async () => {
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
        assertOnlyVolumeMount(capturedSpec, true, 'gp-s6-data');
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
    it('uses only a readOnly volume mount and extracts outputArchive tar into destination host file', async () => {
        await withTempDir('gp-vol-test-out-', async (destHostDir) => {
            const expectedBytes = Buffer.from('PK\x03\x04fake-zip-content', 'latin1');
            let capturedSpec: any = null;

            await copyNamedVolumeFileToHost({
                serverId: 8,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/backups/world.zip',
                destHostDir,
                destFileName: 'world.zip',
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    assert.ok(spec.outputArchive, 'expected outputArchive');
                    assert.equal(spec.outputArchive.path, '/tmp/gp-out/world.zip');
                    await spec.outputArchive.consume(
                        makeSingleFileTarStream('world.zip', expectedBytes)
                    );
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assertOnlyVolumeMount(capturedSpec, true, 'gp-s8-data');
            assert.match(capturedSpec.cmd[2], /mkdir -p \/tmp\/gp-out && cp -- "\$p" "\/tmp\/gp-out\/\$name"/);
            assert.deepEqual(capturedSpec.cmd.slice(-2), ['/src/backups/world.zip', 'world.zip']);

            const actual = await fs.readFile(path.join(destHostDir, 'world.zip'));
            assert.deepEqual(actual, expectedBytes);
        });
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
    it('archives dir using tar -czf into /tmp/gp-out, extracts outputArchive, and returns format targz', async () => {
        await withTempDir('gp-vol-test-arch-', async (destHostDir) => {
            const expectedArchive = Buffer.from('\x1f\x8b\x08\x00fake-targz', 'latin1');
            let capturedSpec: any = null;

            const result = await archiveNamedVolumeDirToHost({
                serverId: 10,
                image: 'alpine',
                mountKey: 'data',
                apiPath: '/world',
                destHostDir,
                destFileName: 'world',
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    assert.ok(spec.outputArchive, 'expected outputArchive');
                    assert.equal(spec.outputArchive.path, '/tmp/gp-out/world.tar.gz');
                    await spec.outputArchive.consume(
                        makeSingleFileTarStream('world.tar.gz', expectedArchive)
                    );
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assert.deepEqual(result, { format: 'targz' });
            assertOnlyVolumeMount(capturedSpec, true, 'gp-s10-data');
            assert.match(
                capturedSpec.cmd[2],
                /mkdir -p \/tmp\/gp-out && tar -czf "\/tmp\/gp-out\/\$name" -C "\$p" \./
            );
            assert.deepEqual(capturedSpec.cmd.slice(-2), ['/src/world', 'world.tar.gz']);

            const actual = await fs.readFile(path.join(destHostDir, 'world.tar.gz'));
            assert.deepEqual(actual, expectedArchive);
        });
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
    it('packs directory tree via inputArchives tar (skipping symlinks) with only a volume mount', async () => {
        await withTempDir('gp-vol-test-dir-', async (hostDir) => {
            await fs.writeFile(path.join(hostDir, 'root.txt'), 'root content');
            await fs.mkdir(path.join(hostDir, 'sub', 'nested'), { recursive: true });
            await fs.writeFile(path.join(hostDir, 'sub', 'nested', 'deep.cfg'), 'k=v\n');
            await fs.symlink('/etc/passwd', path.join(hostDir, 'evil-link'));

            let capturedSpec: any = null;
            let entries: ExtractedTarEntry[] = [];

            await copyHostDirIntoNamedVolume({
                serverId: 11,
                image: 'alpine',
                mountKey: 'data',
                destApiPath: '/extracted',
                hostDir,
                ownership: { uid: 1000, gid: 1000 },
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    assert.equal(spec.inputArchives?.length, 1);
                    assert.equal(spec.inputArchives![0].path, '/tmp');
                    entries = await unpackTarStream(spec.inputArchives![0].stream);
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assertOnlyVolumeMount(capturedSpec, false, 'gp-s11-data');
            assert.deepEqual(capturedSpec.cmd.slice(-3), ['/src/extracted', '1000', '1000']);
            assert.match(capturedSpec.cmd[2], /^set -e/m);
            assert.match(capturedSpec.cmd[2], /cp -a -- "\$entry" "\$dest\/"/);
            assert.doesNotMatch(capturedSpec.cmd[2], /cp -a \/tmp\/gp-in\/\. "\$dest"/);

            const byName = new Map(entries.map((e) => [e.name, e]));
            assert.equal(byName.get('gp-in')?.type, 'directory');
            assert.equal(byName.get('gp-in/root.txt')?.content.toString('utf8'), 'root content');
            assert.equal(byName.get('gp-in/sub')?.type, 'directory');
            assert.equal(byName.get('gp-in/sub/nested')?.type, 'directory');
            assert.equal(byName.get('gp-in/sub/nested/deep.cfg')?.content.toString('utf8'), 'k=v\n');
            assert.equal(byName.has('gp-in/evil-link'), false, 'symlinks must be skipped');
        });
    });

    it('handles an empty host directory gracefully', async () => {
        await withTempDir('gp-vol-test-empty-', async (hostDir) => {
            let capturedSpec: any = null;
            let entries: ExtractedTarEntry[] = [];

            await copyHostDirIntoNamedVolume({
                serverId: 11,
                image: 'alpine',
                mountKey: 'data',
                destApiPath: '/extracted',
                hostDir,
                runOneShot: async (spec) => {
                    capturedSpec = spec;
                    entries = await unpackTarStream(spec.inputArchives![0].stream);
                    return { exitCode: 0, stdout: '', stderr: '' };
                },
            });

            assertOnlyVolumeMount(capturedSpec, false, 'gp-s11-data');
            assert.equal(entries.length, 1);
            assert.equal(entries[0].name, 'gp-in');
            assert.equal(entries[0].type, 'directory');
        });
    });

    it('maps exit codes 21, 22, 23 to 400/404/400', async () => {
        await withTempDir('gp-vol-test-dir-err-', async (hostDir) => {
            for (const [exitCode, statusCode] of [[21, 400], [22, 404], [23, 400]] as const) {
                await assert.rejects(
                    () =>
                        copyHostDirIntoNamedVolume({
                            serverId: 11,
                            image: 'alpine',
                            mountKey: 'data',
                            destApiPath: '/extracted',
                            hostDir,
                            runOneShot: async (spec) => {
                                await unpackTarStream(spec.inputArchives![0].stream);
                                return { exitCode, stdout: '', stderr: '' };
                            },
                        }),
                    (err: any) => err.statusCode === statusCode
                );
            }
        });
    });
});
