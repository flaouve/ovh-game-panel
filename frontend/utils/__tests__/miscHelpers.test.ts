import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getInstallStepLabel } from '../installStepLabels.ts';
import { nextId } from '../uid.ts';

describe('getInstallStepLabel', () => {
  it('maps known step keys to friendly labels', () => {
    assert.equal(getInstallStepLabel('pulling_image'), 'Pulling container image');
    assert.equal(getInstallStepLabel('starting_container'), 'Starting container');
  });

  it('humanizes unknown step keys by replacing underscores', () => {
    assert.equal(getInstallStepLabel('custom_verify_step'), 'custom verify step');
  });
});

describe('nextId', () => {
  it('returns strictly increasing unique integer ids', () => {
    const a = nextId();
    const b = nextId();
    const c = nextId();
    assert.ok(Number.isInteger(a));
    assert.equal(b, a + 1);
    assert.equal(c, b + 1);
  });
});
