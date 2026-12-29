import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    boundedInt,
    contentLengthHeader,
    optionalBoolean,
    optionalNumber,
    optionalQueryString,
    optionalTrimmedString,
    queryString,
    requireBodyObject,
    requirePositiveInt,
    requireRecord,
    requireString,
    requireTrimmedString,
    stringArray,
} from '../httpValidation.js';

describe('httpValidation', () => {
    it('validates positive integer ids', () => {
        assert.equal(requirePositiveInt('42', 'bad id'), 42);
        assert.equal(requirePositiveInt(7, 'bad id'), 7);
        assert.throws(() => requirePositiveInt('0', 'bad id'), { statusCode: 400 });
        assert.throws(() => requirePositiveInt('-3', 'bad id'), { statusCode: 400 });
        assert.throws(() => requirePositiveInt('abc', 'bad id'), { statusCode: 400 });
    });

    it('validates body objects and records', () => {
        assert.deepEqual(requireBodyObject({ a: 1 }), { a: 1 });
        assert.throws(() => requireBodyObject(null), { statusCode: 400 });
        assert.throws(() => requireBodyObject([]), { statusCode: 400 });
        assert.throws(() => requireBodyObject('str'), { statusCode: 400 });

        assert.deepEqual(requireRecord({ k: 'v' }, 'bad'), { k: 'v' });
        assert.throws(() => requireRecord([], 'bad'), { statusCode: 400 });
    });

    it('handles trimmed and required strings', () => {
        assert.equal(optionalTrimmedString('  hi  '), 'hi');
        assert.equal(optionalTrimmedString('   '), undefined);
        assert.equal(optionalTrimmedString(123), undefined);
        assert.equal(requireTrimmedString(' ok ', 'missing'), 'ok');
        assert.throws(() => requireTrimmedString('  ', 'missing'), { statusCode: 400 });
        assert.equal(requireString('', 'bad'), '');
        assert.throws(() => requireString(42, 'bad'), { statusCode: 400 });
        assert.equal(optionalQueryString(' foo '), 'foo');
        assert.equal(optionalQueryString(['a']), undefined);
        assert.equal(queryString('val', '/'), 'val');
        assert.equal(queryString(undefined, '/'), '/');
    });

    it('handles optional booleans and numbers', () => {
        assert.equal(optionalBoolean(undefined, 'bad'), undefined);
        assert.equal(optionalBoolean(null, 'bad'), undefined);
        assert.equal(optionalBoolean(true, 'bad'), true);
        assert.throws(() => optionalBoolean('true', 'bad'), { statusCode: 400 });

        assert.equal(optionalNumber(undefined, 'bad'), undefined);
        assert.equal(optionalNumber(' 12.5 ', 'bad'), 12.5);
        assert.equal(optionalNumber(0, 'bad'), 0);
        assert.throws(() => optionalNumber('', 'bad'), { statusCode: 400 });
        assert.throws(() => optionalNumber(Number.NaN, 'bad'), { statusCode: 400 });
        assert.throws(() => optionalNumber('nope', 'bad'), { statusCode: 400 });
    });

    it('clamps bounded integers and parses content-length safely', () => {
        assert.equal(boundedInt('50', 10, 1, 20), 20);
        assert.equal(boundedInt('-5', 10, 1, 20), 1);
        assert.equal(boundedInt('abc', 10, 1, 20), 10);

        assert.equal(contentLengthHeader('1024'), 1024);
        assert.equal(contentLengthHeader(['2048', '512']), 2048);
        assert.equal(contentLengthHeader('-1'), 0);
        assert.equal(contentLengthHeader(undefined), 0);
    });

    it('validates non-empty trimmed string arrays', () => {
        assert.deepEqual(stringArray([' a ', 'b'], 'bad'), ['a', 'b']);
        assert.throws(() => stringArray('not-array', 'bad'), { statusCode: 400 });
        assert.throws(() => stringArray(['ok', '   '], 'bad'), { statusCode: 400 });
        assert.throws(() => stringArray(['ok', 1], 'bad'), { statusCode: 400 });
    });
});
