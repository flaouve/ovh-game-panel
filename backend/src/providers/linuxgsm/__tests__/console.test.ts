import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

let sanitizeLinuxGsmScriptName: (raw?: string) => string;

before(async () => {
    process.env.DOMAIN ??= 'localhost';
    process.env.PORT ??= '3001';
    process.env.JWT_SECRET ??= 'test-secret-for-unit-tests';
    ({ sanitizeLinuxGsmScriptName } = await import('../console.js'));
});

describe('sanitizeLinuxGsmScriptName', () => {
    it('keeps safe script name characters and trims whitespace', () => {
        assert.equal(sanitizeLinuxGsmScriptName('  cs2server  '), 'cs2server');
        assert.equal(sanitizeLinuxGsmScriptName('rust_server-1.sh'), 'rust_server-1.sh');
    });

    it('strips shell metacharacters and path separators', () => {
        assert.equal(sanitizeLinuxGsmScriptName('cs2;rm -rf /'), 'cs2rm-rf');
        assert.equal(sanitizeLinuxGsmScriptName('$(whoami)'), 'whoami');
        assert.equal(sanitizeLinuxGsmScriptName('../../../bin/sh'), '......binsh');
        assert.equal(sanitizeLinuxGsmScriptName(''), '');
        assert.equal(sanitizeLinuxGsmScriptName(undefined), '');
    });
});
