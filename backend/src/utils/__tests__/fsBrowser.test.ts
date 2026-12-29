import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
    contentDispositionAttachment,
    ensureIsDir,
    ensureIsFile,
    ensureResolvedPathInsideRoot,
    getBasenameFromApiPath,
    guessContentTypeByName,
    isPathInsideArea,
    listDirectory,
    resolveSafeChildPath,
} from '../fsBrowser.js';

describe('resolveSafeChildPath', () => {
    it('resolves valid relative and leading-slash paths inside root', () => {
        const root = '/srv/game';
        assert.equal(resolveSafeChildPath(root, '/').apiPath, '/');
        assert.equal(resolveSafeChildPath(root, '').apiPath, '/');
        assert.equal(resolveSafeChildPath(root, '/world/level.dat').absPath, path.resolve(root, 'world/level.dat'));
        assert.equal(resolveSafeChildPath(root, 'configs/server.cfg').apiPath, '/configs/server.cfg');
    });

    it('rejects null bytes and traversal escaping root', () => {
        const root = '/srv/game';
        assert.throws(() => resolveSafeChildPath(root, '/foo\0bar'));
        assert.throws(() => resolveSafeChildPath(root, '/../../etc/passwd'));
        assert.throws(() => resolveSafeChildPath(root, '../secret'));
    });

    it('rejects internal .. segments strictly before normalization', () => {
        const root = '/srv/game';
        assert.throws(() => resolveSafeChildPath(root, '/a/b/../c.txt'), /Invalid path/);
    });
});

describe('isPathInsideArea', () => {
    it('accepts base path itself and descendants', () => {
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/backups'), true);
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/backups/world.zip'), true);
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/backups/2026/a.zip'), true);
        assert.equal(isPathInsideArea('/', '/anything'), true);
    });

    it('rejects paths that escape the base area or only share a string prefix', () => {
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/config.json'), false);
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/backups/../secret.zip'), false);
        assert.equal(isPathInsideArea('/game/Server/backups', '/game/Server/backups-other/file.zip'), false);
    });
});

describe('fsBrowser metadata helpers', () => {
    it('extracts basename cleanly with default fallback', () => {
        assert.equal(getBasenameFromApiPath('/a/b/world.zip'), 'world.zip');
        assert.equal(getBasenameFromApiPath('/single.txt'), 'single.txt');
        assert.equal(getBasenameFromApiPath('/'), 'file');
    });

    it('builds safe Content-Disposition attachment headers', () => {
        const header = contentDispositionAttachment('my "file"\r\n.zip');
        assert.match(header, /^attachment;/);
        assert.ok(!header.includes('\r'));
        assert.ok(!header.includes('\n'));
    });

    it('guesses content types for common files and falls back to octet-stream', () => {
        assert.match(guessContentTypeByName('config.json'), /json/i);
        assert.match(guessContentTypeByName('notes.txt'), /text\/plain/i);
        assert.equal(guessContentTypeByName('archive.binunknown'), 'application/octet-stream');
    });
});

describe('fsBrowser filesystem guards', () => {
    let tmpRoot: string;
    let filePath: string;
    let subDir: string;

    before(async () => {
        tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gp-fsbrowser-test-'));
        subDir = path.join(tmpRoot, 'subdir');
        filePath = path.join(tmpRoot, 'hello.txt');
        await fs.mkdir(subDir);
        await fs.writeFile(filePath, 'hello', 'utf8');
    });

    after(async () => {
        await fs.rm(tmpRoot, { recursive: true, force: true });
    });

    it('verifies files and directories properly', async () => {
        const rootReal = await fs.realpath(tmpRoot);
        await ensureResolvedPathInsideRoot(filePath, rootReal);
        await ensureIsFile(filePath, rootReal);
        await ensureIsDir(subDir, rootReal);

        await assert.rejects(() => ensureIsFile(subDir, rootReal));
        await assert.rejects(() => ensureIsDir(filePath, rootReal));
    });

    it('lists directory entries', async () => {
        const entries = await listDirectory(tmpRoot);
        const names = entries.map((e) => e.name).sort();
        assert.deepEqual(names, ['hello.txt', 'subdir']);
    });
});
