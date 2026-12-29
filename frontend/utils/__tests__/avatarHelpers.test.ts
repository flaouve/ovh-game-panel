import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AVATAR_BYTES,
  validateClientAvatarFile,
  isLikelyValidEmail,
  resolveAvatarDisplayUrl,
} from '../avatarHelpers.ts';

describe('validateClientAvatarFile', () => {
  it('accepts PNG, JPEG, GIF, and WebP files within 2 MB', () => {
    assert.deepEqual(
      validateClientAvatarFile({ name: 'pic.png', type: 'image/png', size: 120_000 }),
      { ok: true }
    );
    assert.deepEqual(
      validateClientAvatarFile({ name: 'pic.jpg', type: 'image/jpeg', size: 500_000 }),
      { ok: true }
    );
    assert.deepEqual(
      validateClientAvatarFile({ name: 'pic.webp', type: 'image/webp', size: 200_000 }),
      { ok: true }
    );
    assert.deepEqual(
      validateClientAvatarFile({ name: 'pic.gif', type: 'image/gif', size: 1024 }),
      { ok: true }
    );
  });

  it('rejects SVG and non-image files', () => {
    const svg = validateClientAvatarFile({ name: 'evil.svg', type: 'image/svg+xml', size: 500 });
    assert.equal(svg.ok, false);
    const pdf = validateClientAvatarFile({ name: 'doc.pdf', type: 'application/pdf', size: 500 });
    assert.equal(pdf.ok, false);
  });

  it('rejects empty or oversized files (> 2 MB)', () => {
    const empty = validateClientAvatarFile({ name: 'a.png', type: 'image/png', size: 0 });
    assert.equal(empty.ok, false);
    const big = validateClientAvatarFile({
      name: 'a.png',
      type: 'image/png',
      size: MAX_AVATAR_BYTES + 1,
    });
    assert.equal(big.ok, false);
  });
});

describe('isLikelyValidEmail', () => {
  it('validates basic emails cleanly', () => {
    assert.equal(isLikelyValidEmail('pal@example.com'), true);
    assert.equal(isLikelyValidEmail('  PAL@Example.ORG '), true);
    assert.equal(isLikelyValidEmail(''), false);
    assert.equal(isLikelyValidEmail('not-an-email'), false);
  });
});

describe('resolveAvatarDisplayUrl', () => {
  it('returns safe relative /api/users/... or https://www.gravatar.com/... URLs only', () => {
    const validHash = 'a'.repeat(64);
    assert.equal(
      resolveAvatarDisplayUrl('/api/users/1/avatar?v=123'),
      '/api/users/1/avatar?v=123'
    );
    assert.equal(
      resolveAvatarDisplayUrl(`https://www.gravatar.com/avatar/${validHash}?s=256&d=identicon`),
      `https://www.gravatar.com/avatar/${validHash}?s=256&d=identicon`
    );
    assert.equal(resolveAvatarDisplayUrl('https://www.gravatar.com/avatar/not-a-hash'), null);
    assert.equal(resolveAvatarDisplayUrl('/api/users/evil/avatar'), null);
    assert.equal(resolveAvatarDisplayUrl('javascript:alert(1)'), null);
    assert.equal(resolveAvatarDisplayUrl('https://evil.example/x.png'), null);
    assert.equal(resolveAvatarDisplayUrl(null), null);
  });
});
