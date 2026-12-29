import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getErrorStatusCode, getPublicErrorMessage } from '../routeErrors.js';

describe('routeErrors', () => {
    it('extracts valid HTTP error status codes and falls back for invalid values', () => {
        assert.equal(getErrorStatusCode(Object.assign(new Error('bad'), { statusCode: 404 })), 404);
        assert.equal(getErrorStatusCode(Object.assign(new Error('bad'), { statusCode: 503 })), 503);
        assert.equal(getErrorStatusCode(Object.assign(new Error('bad'), { statusCode: 200 })), 500);
        assert.equal(getErrorStatusCode(new Error('boom')), 500);
        assert.equal(getErrorStatusCode(new Error('boom'), 422), 422);
    });

    it('hides internal 5xx messages unless marked publicMessage on 501', () => {
        const internal = Object.assign(new Error('SQL syntax error'), { statusCode: 500 });
        assert.equal(getPublicErrorMessage(internal, 'Internal failure'), 'Internal failure');

        const notImplementedPrivate = Object.assign(new Error('secret path details'), { statusCode: 501 });
        assert.equal(getPublicErrorMessage(notImplementedPrivate, 'Not supported'), 'Not supported');

        const notImplementedPublic = Object.assign(new Error('Feature not supported for this provider'), {
            statusCode: 501,
            publicMessage: true,
        });
        assert.equal(
            getPublicErrorMessage(notImplementedPublic, 'Not supported'),
            'Feature not supported for this provider'
        );

        const clientErr = Object.assign(new Error('Invalid port'), { statusCode: 400 });
        assert.equal(getPublicErrorMessage(clientErr, 'Bad request'), 'Invalid port');
    });
});
