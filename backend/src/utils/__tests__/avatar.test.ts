import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  AVATAR_MAX_BYTES,
  detectAvatarMimeType,
  computeGravatarHash,
  buildGravatarUrl,
  isValidAvatarFilename,
  validateAndClassifyAvatar,
  writeAvatarFile,
  deleteAvatarFile,
  resolveAvatarPath,
} from '../avatar.js';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const GIF89A_HEADER = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00', 'binary');
const WEBP_HEADER = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary');

describe('avatar magic-byte detection', () => {
  it('detects PNG, JPEG, GIF, and WebP from magic bytes', () => {
    assert.deepEqual(detectAvatarMimeType(PNG_HEADER), { mime: 'image/png', ext: 'png' });
    assert.deepEqual(detectAvatarMimeType(JPEG_HEADER), { mime: 'image/jpeg', ext: 'jpg' });
    assert.deepEqual(detectAvatarMimeType(GIF89A_HEADER), { mime: 'image/gif', ext: 'gif' });
    assert.deepEqual(detectAvatarMimeType(WEBP_HEADER), { mime: 'image/webp', ext: 'webp' });
  });

  it('rejects SVG, HTML, executables, and empty/short buffers', () => {
    assert.equal(detectAvatarMimeType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectAvatarMimeType(Buffer.from('<!doctype html><script>alert(1)</script>')), null);
    assert.equal(detectAvatarMimeType(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00')), null);
    assert.equal(detectAvatarMimeType(Buffer.alloc(0)), null);
    assert.equal(detectAvatarMimeType(Buffer.from([0x89, 0x50])), null);
  });
});

describe('validateAndClassifyAvatar', () => {
  it('accepts valid image within 2 MB limit', () => {
    const result = validateAndClassifyAvatar(PNG_HEADER);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.mime, 'image/png');
      assert.equal(result.ext, 'png');
    }
  });

  it('rejects empty buffer', () => {
    const result = validateAndClassifyAvatar(Buffer.alloc(0));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 400);
  });

  it('rejects payloads larger than AVATAR_MAX_BYTES with 413', () => {
    const oversized = Buffer.alloc(AVATAR_MAX_BYTES + 1);
    PNG_HEADER.copy(oversized, 0);
    const result = validateAndClassifyAvatar(oversized);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 413);
  });

  it('rejects disguised SVG/HTML payload with 415', () => {
    const result = validateAndClassifyAvatar(Buffer.from('<svg><script>alert(1)</script></svg>'));
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.status, 415);
  });
});

describe('Gravatar helpers', () => {
  it('normalizes email (trim + lowercase) and computes SHA-256 hash', () => {
    const expected = crypto.createHash('sha256').update('user@example.com').digest('hex');
    assert.equal(computeGravatarHash('  User@Example.COM  '), expected);
  });

  it('rejects invalid email formats', () => {
    assert.equal(computeGravatarHash(''), null);
    assert.equal(computeGravatarHash('not-an-email'), null);
    assert.equal(computeGravatarHash('a@b'), null);
    assert.equal(computeGravatarHash('bad\n@example.com'), null);
  });

  it('builds strict HTTPS Gravatar URL only for valid 64-char sha256 hex', () => {
    const hash = crypto.createHash('sha256').update('pal@example.com').digest('hex');
    assert.equal(
      buildGravatarUrl(hash),
      `https://www.gravatar.com/avatar/${hash}?s=256&d=identicon`
    );
    assert.equal(buildGravatarUrl('../etc/passwd'), null);
    assert.equal(buildGravatarUrl('abc123'), null);
    assert.equal(buildGravatarUrl(null), null);
  });
});

describe('avatar filesystem safety', () => {
  it('validates generated filenames and rejects traversal', () => {
    assert.equal(isValidAvatarFilename('550e8400-e29b-41d4-a716-446655440000.png'), true);
    assert.equal(isValidAvatarFilename('../evil.png'), false);
    assert.equal(isValidAvatarFilename('sub/file.png'), false);
    assert.equal(isValidAvatarFilename('avatar.svg'), false);
    assert.equal(isValidAvatarFilename(''), false);
  });

  it('writes with 0o600 permissions, resolves safely, refuses symlinks, and deletes cleanly', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pal-avatar-test-'));
    try {
      const filename = await writeAvatarFile(tmpRoot, PNG_HEADER, 'png');
      assert.equal(isValidAvatarFilename(filename), true);

      const resolved = resolveAvatarPath(tmpRoot, filename);
      assert.ok(resolved);
      const stat = await fs.stat(resolved!);
      assert.equal(stat.mode & 0o777, 0o600);

      // Symlink must be rejected by resolveAvatarPath
      const target = path.join(tmpRoot, 'outside.txt');
      await fs.writeFile(target, 'secret');
      const linkName = '11111111-1111-4111-8111-111111111111.png';
      await fs.symlink(target, path.join(tmpRoot, linkName));
      assert.equal(resolveAvatarPath(tmpRoot, '../outside.txt'), null);

      await deleteAvatarFile(tmpRoot, filename);
      assert.equal(resolveAvatarPath(tmpRoot, filename), null);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
