import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getFilenameFromDisposition, getPathFilename } from '../api/helpers.ts';

describe('api helpers', () => {
  it('extracts filenames from paths with fallback', () => {
    assert.equal(getPathFilename('/world/saves/level.dat', 'fallback'), 'level.dat');
    assert.equal(getPathFilename('/', 'fallback'), 'fallback');
    assert.equal(getPathFilename('', 'fallback'), 'fallback');
  });

  it('parses RFC 5987 and quoted filenames from Content-Disposition', () => {
    assert.equal(
      getFilenameFromDisposition("attachment; filename*=UTF-8''my%20backup.zip", 'fallback.zip'),
      'my backup.zip'
    );
    assert.equal(
      getFilenameFromDisposition('attachment; filename="server.log"', 'fallback.log'),
      'server.log'
    );
    assert.equal(getFilenameFromDisposition(undefined, 'fallback.bin'), 'fallback.bin');
    assert.equal(getFilenameFromDisposition('inline', 'fallback.bin'), 'fallback.bin');
    assert.equal(
      getFilenameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A", 'fallback.bin'),
      '%E0%A4%A'
    );
  });
});
