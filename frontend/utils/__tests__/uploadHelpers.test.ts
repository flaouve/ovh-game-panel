import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isRetryableUploadError, retryWithBackoff, runWithConcurrency } from '../uploadHelpers.ts';

describe('uploadHelpers', () => {
  it('runs tasks with bounded concurrency and preserves order of indices', async () => {
    let active = 0;
    let peak = 0;
    const seen: number[] = [];

    await runWithConcurrency([10, 20, 30, 40, 50], 2, async (item, index) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      seen[index] = item * 2;
      active--;
    });

    assert.ok(peak <= 2, `Expected peak concurrency <= 2, got ${peak}`);
    assert.deepEqual(seen, [20, 40, 60, 80, 100]);
  });

  it('classifies 5xx and network errors as retryable and 4xx as non-retryable', () => {
    assert.equal(isRetryableUploadError({ response: { status: 500 } }), true);
    assert.equal(isRetryableUploadError({ response: { status: 503 } }), true);
    assert.equal(isRetryableUploadError(new Error('network down')), true);
    assert.equal(isRetryableUploadError({ response: { status: 400 } }), false);
    assert.equal(isRetryableUploadError({ response: { status: 404 } }), false);
  });

  it('retries transient errors and stops on non-retryable errors', async () => {
    let attempts = 0;
    const result = await retryWithBackoff(
      async () => {
        attempts++;
        if (attempts < 3) throw { response: { status: 502 } };
        return 'ok';
      },
      { attempts: 3, baseDelayMs: 1 }
    );
    assert.equal(result, 'ok');
    assert.equal(attempts, 3);

    let clientAttempts = 0;
    await assert.rejects(
      () =>
        retryWithBackoff(
          async () => {
            clientAttempts++;
            throw { response: { status: 400 } };
          },
          { attempts: 3, baseDelayMs: 1 }
        )
    );
    assert.equal(clientAttempts, 1);
  });
});
