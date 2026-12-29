import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { extractTokenFromHeader, generateToken, verifyToken } from '../auth.js';

before(() => {
    process.env.DOMAIN ??= 'localhost';
    process.env.PORT ??= '3001';
    process.env.JWT_SECRET ??= 'test-secret-for-unit-tests-only';
});

describe('extractTokenFromHeader', () => {
    it('extracts token from valid Bearer headers case-insensitively', () => {
        assert.equal(extractTokenFromHeader('Bearer abc.def.ghi'), 'abc.def.ghi');
        assert.equal(extractTokenFromHeader('bearer token-123'), 'token-123');
        assert.equal(extractTokenFromHeader('BEARER tok'), 'tok');
    });

    it('returns null for missing, empty, or non-Bearer headers', () => {
        assert.equal(extractTokenFromHeader(undefined), null);
        assert.equal(extractTokenFromHeader(''), null);
        assert.equal(extractTokenFromHeader('Basic dXNlcjpwYXNz'), null);
        assert.equal(extractTokenFromHeader('Bearer'), null);
        assert.equal(extractTokenFromHeader('Bearer '), null);
    });
});

describe('JWT generateToken & verifyToken', () => {
    it('roundtrips a valid HS256 payload and rejects tampered tokens', () => {
        const token = generateToken({
            userId: 42,
            username: 'alice',
            isRoot: false,
            tokenVersion: 3,
        });
        const decoded = verifyToken(token);
        assert.equal(decoded.userId, 42);
        assert.equal(decoded.username, 'alice');
        assert.equal(decoded.isRoot, false);
        assert.equal(decoded.tokenVersion, 3);

        const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;
        assert.throws(() => verifyToken(tampered));
    });
});
