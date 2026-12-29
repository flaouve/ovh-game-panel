import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  supportsBackupCreate,
  supportsBackupRename,
  supportsConsoleCommand,
} from '../providerCapabilities.ts';

describe('providerCapabilities', () => {
  it('defaults to supported when metadata is missing or invalid JSON', () => {
    assert.equal(supportsConsoleCommand(null), true);
    assert.equal(supportsConsoleCommand(undefined), true);
    assert.equal(supportsConsoleCommand('{bad json'), true);
    assert.equal(supportsBackupCreate(null), true);
    assert.equal(supportsBackupRename(undefined), true);
  });

  it('respects explicit capability flags', () => {
    const restricted = JSON.stringify({
      capabilities: {
        consoleCommand: false,
        backup: { type: 'native-file-pair', supportsCreate: false },
      },
    });
    assert.equal(supportsConsoleCommand(restricted), false);
    assert.equal(supportsBackupCreate(restricted), false);
    assert.equal(supportsBackupRename(restricted), false);

    const full = JSON.stringify({
      capabilities: {
        consoleCommand: true,
        backup: { type: 'archive', supportsCreate: true },
      },
    });
    assert.equal(supportsConsoleCommand(full), true);
    assert.equal(supportsBackupCreate(full), true);
    assert.equal(supportsBackupRename(full), true);
  });
});
