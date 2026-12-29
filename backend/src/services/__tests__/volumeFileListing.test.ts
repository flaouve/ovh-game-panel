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
        assert.equal(capturedSpec.cmd[capturedSpec.cmd.length - 1], '/src/worlds/main');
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
});
