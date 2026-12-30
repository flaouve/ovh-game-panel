import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { extract as createTarExtract, pack as createTarPack } from 'tar-stream';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
    FULL_SNAPSHOT_NAME_RE,
    archiveMountDirectory,
    assertValidFullSnapshotName,
    buildSnapshotManifest,
    consumeSnapshotArchiveStream,
    createFullImageSnapshot,
    deleteFullImageSnapshot,
    isFullSnapshotName,
    listFullImageSnapshots,
    resolveFullImageSnapshotDir,
} from '../fullImageSnapshots.js';

describe('fullImageSnapshots', () => {
    let tempRoot: string;

    beforeEach(async () => {
        tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gp-snapshot-test-'));
    });

    afterEach(async () => {
        await fs.rm(tempRoot, { recursive: true, force: true });
    });

    describe('name validation', () => {
        it('accepts valid full-snapshot names and rejects traversal or invalid names', () => {
            assert.equal(isFullSnapshotName('full-snapshot-20261229-142000'), true);
            assert.equal(isFullSnapshotName('full-snapshot-20261229-142000-ab12'), true);
            assert.equal(FULL_SNAPSHOT_NAME_RE.test('full-snapshot-20261229-142000-z9x0'), true);

            assert.equal(isFullSnapshotName('../full-snapshot-20261229-142000'), false);
            assert.equal(isFullSnapshotName('full-snapshot-20261229-142000/..'), false);
            assert.equal(isFullSnapshotName('.tmp-full-snapshot-20261229-142000'), false);
            assert.equal(isFullSnapshotName('backup-2026.tar.gz'), false);
            assert.throws(
                () => assertValidFullSnapshotName('../evil'),
                (err: unknown) => err instanceof Error && err.message === 'Invalid snapshot name'
            );
        });
    });

    describe('buildSnapshotManifest', () => {
        it('includes config metadata and envKeys without leaking secret env values', () => {
            const server = {
                id: 42,
                name: 'My Custom MC',
                provider: 'external',
                docker_image: 'custom/mc:latest',
                docker_image_digest: 'sha256:abc123',
                docker_container_id: 'container-42',
                ports_json: JSON.stringify({ tcp: [{ host: 25565, container: 25565 }], udp: [] }),
                mounts_json: JSON.stringify([{ key: 'data', containerPath: '/data' }]),
                env_json: JSON.stringify(['RCON_PASSWORD=supersecret', 'SERVER_PORT=25565']),
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            const manifest = buildSnapshotManifest({
                server,
                snapshotName: 'full-snapshot-20261229-142000-ab12',
                imageArchive: 'image.tar',
                mountArchives: [{ key: 'data', containerPath: '/data', archive: 'mounts/data.tar.gz' }],
                createdAt: '2026-12-29T14:20:00.000Z',
            });

            assert.equal(manifest.version, 1);
            assert.equal(manifest.type, 'full-image');
            assert.equal(manifest.serverId, 42);
            assert.equal(manifest.dockerImage, 'custom/mc:latest');
            assert.deepEqual(manifest.envKeys, ['RCON_PASSWORD', 'SERVER_PORT']);
            assert.equal(JSON.stringify(manifest).includes('supersecret'), false);
            assert.equal(manifest.mountArchives.length, 1);
        });
    });

    describe('archiveMountDirectory', () => {
        it('archives regular files and directories while skipping symlinks', async () => {
            const mountDir = path.join(tempRoot, 'data');
            await fs.mkdir(path.join(mountDir, 'world'), { recursive: true });
            await fs.writeFile(path.join(mountDir, 'server.properties'), 'motd=Hello\n');
            await fs.writeFile(path.join(mountDir, 'world', 'level.dat'), 'worldbytes');
            const outsideSecret = path.join(tempRoot, 'outside-secret.txt');
            await fs.writeFile(outsideSecret, 'TOP_SECRET');
            await fs.symlink(outsideSecret, path.join(mountDir, 'secret-link.txt'));

            const archivePath = path.join(tempRoot, 'data.tar.gz');
            const result = await archiveMountDirectory(mountDir, archivePath);
            assert.equal(result.skipped, false);
            assert.equal(result.fileCount, 2);

            const extracted: Record<string, string> = {};
            await new Promise<void>((resolve, reject) => {
                const extract = createTarExtract();
                extract.on('entry', (header, stream, next) => {
                    const chunks: Buffer[] = [];
                    stream.on('data', (chunk) => chunks.push(chunk));
                    stream.on('end', () => {
                        if (header.type === 'file') {
                            extracted[header.name] = Buffer.concat(chunks).toString('utf8');
                        }
                        next();
                    });
                    stream.on('error', reject);
                });
                extract.on('finish', resolve);
                extract.on('error', reject);
                createReadStream(archivePath).pipe(createGunzip()).pipe(extract);
            });

            assert.equal(extracted['server.properties'], 'motd=Hello\n');
            assert.equal(extracted['world/level.dat'], 'worldbytes');
            assert.equal('secret-link.txt' in extracted, false);
        });
    });

    describe('snapshot lifecycle (create, list, resolve, delete)', () => {
        it('creates a full snapshot atomically, skips backup mounts, lists size, and deletes safely', async () => {
            const serverId = 7;
            const serverRoot = path.join(tempRoot, String(serverId));
            await fs.mkdir(path.join(serverRoot, 'data'), { recursive: true });
            await fs.mkdir(path.join(serverRoot, 'backup'), { recursive: true });
            await fs.writeFile(path.join(serverRoot, 'data', 'config.yml'), 'ok: true\n');
            await fs.writeFile(path.join(serverRoot, 'backup', 'old.tar.gz'), 'ignore-me');

            const server = {
                id: serverId,
                name: 'Test Server',
                provider: 'external',
                docker_image: 'my/custom:1',
                docker_image_digest: null,
                docker_container_id: 'cid-7',
                ports_json: JSON.stringify({ tcp: [], udp: [] }),
                mounts_json: JSON.stringify([
                    { key: 'data', containerPath: '/data' },
                    { key: 'backup', containerPath: '/backups' },
                ]),
                env_json: JSON.stringify(['FOO=bar']),
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            const result = await createFullImageSnapshot(server, {
                serversDir: tempRoot,
                now: new Date('2026-12-29T14:20:00.000Z'),
                nonce: 'ab12',
                exportImage: async (_containerId, targetPath) => {
                    await fs.writeFile(targetPath, 'FAKE_IMAGE_TAR_CONTENT');
                },
            });

            assert.equal(result.ok, true);
            assert.equal(result.mode, 'full-image');
            assert.equal(result.snapshotName, 'full-snapshot-20261229-142000-ab12');

            const snapDir = path.join(serverRoot, 'snapshots', result.snapshotName!);
            const manifest = JSON.parse(await fs.readFile(path.join(snapDir, 'manifest.json'), 'utf8'));
            assert.deepEqual(manifest.mountArchives.map((m: any) => m.key), ['data']);
            assert.equal(await fs.readFile(path.join(snapDir, 'image.tar'), 'utf8'), 'FAKE_IMAGE_TAR_CONTENT');

            const listed = await listFullImageSnapshots(serverId, { serversDir: tempRoot });
            assert.equal(listed.length, 1);
            assert.equal(listed[0].name, 'full-snapshot-20261229-142000-ab12');
            assert.equal(listed[0].backupType, 'full-image');
            assert.ok(listed[0].size > 0);

            const resolved = await resolveFullImageSnapshotDir(serverId, result.snapshotName!, { serversDir: tempRoot });
            assert.equal(resolved.absPath, await fs.realpath(snapDir));

            await deleteFullImageSnapshot(serverId, result.snapshotName!, { serversDir: tempRoot });
            const listedAfter = await listFullImageSnapshots(serverId, { serversDir: tempRoot });
            assert.equal(listedAfter.length, 0);
        });

        it('cleans up temporary directory and propagates error when image export fails', async () => {
            const serverId = 9;
            const serverRoot = path.join(tempRoot, String(serverId));
            await fs.mkdir(path.join(serverRoot, 'data'), { recursive: true });

            const server = {
                id: serverId,
                name: 'Fail Server',
                provider: 'external',
                docker_image: 'my/custom:1',
                docker_image_digest: null,
                docker_container_id: 'cid-9',
                ports_json: '[]',
                mounts_json: JSON.stringify([{ key: 'data', containerPath: '/data' }]),
                env_json: '[]',
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            await assert.rejects(
                () => createFullImageSnapshot(server, {
                    serversDir: tempRoot,
                    now: new Date('2026-12-29T14:25:00.000Z'),
                    nonce: 'ff00',
                    exportImage: async () => {
                        throw new Error('docker commit boom');
                    },
                }),
                /docker commit boom/
            );

            const snapshotsDir = path.join(serverRoot, 'snapshots');
            const entries = await fs.readdir(snapshotsDir).catch(() => []);
            assert.deepEqual(entries, []);
        });

        it('rejects resolving or deleting a symlinked snapshot directory', async () => {
            const serverId = 11;
            const snapshotsDir = path.join(tempRoot, String(serverId), 'snapshots');
            const externalDir = path.join(tempRoot, 'outside-dir');
            await fs.mkdir(snapshotsDir, { recursive: true });
            await fs.mkdir(externalDir, { recursive: true });
            await fs.writeFile(path.join(externalDir, 'keep.txt'), 'do-not-delete');

            const linkName = 'full-snapshot-20261229-143000-dead';
            await fs.symlink(externalDir, path.join(snapshotsDir, linkName));

            await assert.rejects(
                () => deleteFullImageSnapshot(serverId, linkName, { serversDir: tempRoot }),
                /Invalid snapshot target/i
            );
            assert.equal(await fs.readFile(path.join(externalDir, 'keep.txt'), 'utf8'), 'do-not-delete');
        });

        it('rejects concurrent snapshots for the same server with 409', async () => {
            const serverId = 13;
            const serverRoot = path.join(tempRoot, String(serverId));
            await fs.mkdir(path.join(serverRoot, 'data'), { recursive: true });
            await fs.writeFile(path.join(serverRoot, 'data', 'a.txt'), 'hello');

            const server = {
                id: serverId,
                name: 'Concurrent Server',
                provider: 'external',
                docker_image: 'my/custom:1',
                docker_image_digest: null,
                docker_container_id: 'cid-13',
                ports_json: '[]',
                mounts_json: JSON.stringify([{ key: 'data', containerPath: '/data' }]),
                env_json: '[]',
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            let releaseFirst!: () => void;
            const firstStarted = new Promise<void>((resolve) => {
                releaseFirst = resolve;
            });
            let resolveGate!: () => void;
            const gate = new Promise<void>((resolve) => {
                resolveGate = resolve;
            });

            const first = createFullImageSnapshot(server, {
                serversDir: tempRoot,
                now: new Date('2026-12-29T14:40:00.000Z'),
                nonce: '1111',
                exportImage: async (_cid, targetPath) => {
                    releaseFirst();
                    await gate;
                    await fs.writeFile(targetPath, 'IMAGE');
                },
            });

            await firstStarted;
            await assert.rejects(
                () => createFullImageSnapshot(server, {
                    serversDir: tempRoot,
                    now: new Date('2026-12-29T14:40:00.000Z'),
                    nonce: '2222',
                    exportImage: async (_cid, targetPath) => {
                        await fs.writeFile(targetPath, 'IMAGE2');
                    },
                }),
                (err: any) => err?.statusCode === 409
            );

            resolveGate();
            const res = await first;
            assert.equal(res.ok, true);
        });

        it('ignores .tmp-full-snapshot-* directories and skips traversal mount keys', async () => {
            const serverId = 15;
            const serverRoot = path.join(tempRoot, String(serverId));
            await fs.mkdir(path.join(serverRoot, 'snapshots', '.tmp-full-snapshot-20261229-145000-aaaa'), { recursive: true });
            await fs.mkdir(path.join(serverRoot, 'data'), { recursive: true });
            await fs.writeFile(path.join(serverRoot, 'data', 'ok.txt'), 'ok');

            const server = {
                id: serverId,
                name: 'Traversal Test',
                provider: 'external',
                docker_image: 'my/custom:1',
                docker_image_digest: null,
                docker_container_id: 'cid-15',
                ports_json: '[]',
                mounts_json: JSON.stringify([
                    { key: '../outside', containerPath: '/outside' },
                    { key: 'snapshots', containerPath: '/snapshots' },
                    { key: 'data', containerPath: '/data' },
                ]),
                env_json: '[]',
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            const result = await createFullImageSnapshot(server, {
                serversDir: tempRoot,
                now: new Date('2026-12-29T14:50:00.000Z'),
                nonce: 'bbbb',
                exportImage: async (_cid, targetPath) => {
                    await fs.writeFile(targetPath, 'IMG');
                },
            });

            const listed = await listFullImageSnapshots(serverId, { serversDir: tempRoot });
            assert.deepEqual(listed.map((e) => e.name), [result.snapshotName]);

            const manifestPath = path.join(serverRoot, 'snapshots', result.snapshotName!, 'manifest.json');
            const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
            assert.deepEqual(manifest.mountArchives.map((m: any) => m.key), ['data']);

            const dirMode = (await fs.stat(path.join(serverRoot, 'snapshots'))).mode & 0o777;
            const manifestMode = (await fs.stat(manifestPath)).mode & 0o777;
            assert.equal(dirMode, 0o700);
            assert.equal(manifestMode, 0o600);
        });

        it('falls back to container-based archiving for inaccessible named volume mounts', async () => {
            const serverId = 17;
            const serverRoot = path.join(tempRoot, String(serverId));
            await fs.mkdir(serverRoot, { recursive: true });

            const server = {
                id: serverId,
                name: 'Volume Fallback Server',
                provider: 'external',
                docker_image: 'my/custom:1',
                docker_image_digest: null,
                docker_container_id: 'cid-17',
                ports_json: '[]',
                mounts_json: JSON.stringify([
                    { key: 'data', containerPath: '/data', mode: 'volume' },
                ]),
                env_json: '[]',
                healthcheck_json: null,
                resource_limits_json: null,
            } as any;

            const containerCalls: Array<{ key: string; archiveFileName: string; mountsOutDir: string }> = [];
            const result = await createFullImageSnapshot(server, {
                serversDir: tempRoot,
                now: new Date('2026-12-29T15:00:00.000Z'),
                nonce: 'cccc',
                exportImage: async (_cid, targetPath) => {
                    await fs.writeFile(targetPath, 'VOL_IMG');
                },
                resolveMountHostDir: async () => null,
                archiveVolumeViaContainer: async ({ mount, mountsOutDir, archiveFileName }) => {
                    containerCalls.push({ key: mount.key, archiveFileName, mountsOutDir });
                    await fs.writeFile(path.join(mountsOutDir, archiveFileName), 'FAKE_TAR_GZ');
                },
            });

            assert.equal(result.ok, true);
            assert.equal(containerCalls.length, 1);
            assert.equal(containerCalls[0].key, 'data');
            assert.equal(containerCalls[0].archiveFileName, 'data.tar.gz');

            const snapDir = path.join(serverRoot, 'snapshots', result.snapshotName);
            const manifest = JSON.parse(await fs.readFile(path.join(snapDir, 'manifest.json'), 'utf8'));
            assert.deepEqual(manifest.mountArchives, [
                { key: 'data', containerPath: '/data', archive: 'mounts/data.tar.gz' },
            ]);
            assert.equal(await fs.readFile(path.join(snapDir, 'mounts', 'data.tar.gz'), 'utf8'), 'FAKE_TAR_GZ');
        });
    });

    describe('consumeSnapshotArchiveStream', () => {
        it('extracts the first file entry into outPath', async () => {
            const outPath = path.join(tempRoot, 'data.tar.gz');
            const pack = createTarPack();
            pack.entry({ name: 'gp-snapshot.tar.gz' }, 'ARCHIVE_BYTES');
            pack.finalize();

            await consumeSnapshotArchiveStream(pack, outPath, 'data');

            assert.equal(await fs.readFile(outPath, 'utf8'), 'ARCHIVE_BYTES');
        });

        it('throws when the tar stream contains no file entry', async () => {
            const outPath = path.join(tempRoot, 'missing.tar.gz');
            const pack = createTarPack();
            pack.entry({ name: 'empty-dir/', type: 'directory' });
            pack.finalize();

            await assert.rejects(
                () => consumeSnapshotArchiveStream(pack, outPath, 'data'),
                /Snapshot archive missing/,
            );
            await assert.rejects(() => fs.access(outPath));
        });

        it('removes partial outPath when archive stream errors mid-transfer', async () => {
            const outPath = path.join(tempRoot, 'partial.tar.gz');
            const failing = new Readable({
                read() {
                    this.push(Buffer.from('not-a-valid-tar-header'));
                    this.destroy(new Error('stream interrupted'));
                },
            });

            await assert.rejects(() => consumeSnapshotArchiveStream(failing, outPath, 'data'));
            await assert.rejects(() => fs.access(outPath));
        });
    });
});
