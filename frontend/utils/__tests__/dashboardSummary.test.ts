import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeDashboardSummary } from '../dashboardSummary.ts';

describe('computeDashboardSummary', () => {
  it('counts total, running, transitioning, stopped servers, and online players', () => {
    const summary = computeDashboardSummary(
      [
        { id: '1', status: 'running' },
        { id: '2', status: 'starting' },
        { id: '3', status: 'stopped' },
        { id: '4', status: 'unhealthy' },
        { id: '5', status: 'failed' },
      ],
      {
        '1': { count: 12, max: 20 },
        '2': { count: 0, max: 10 },
        '4': { count: 3, max: 16 },
      }
    );

    assert.equal(summary.total, 5);
    assert.equal(summary.running, 2); // running + unhealthy
    assert.equal(summary.transitioning, 1); // starting
    assert.equal(summary.stopped, 2); // stopped + failed
    assert.equal(summary.playersOnline, 15);
  });

  it('handles empty server lists safely', () => {
    const summary = computeDashboardSummary([], {});
    assert.deepEqual(summary, {
      total: 0,
      running: 0,
      transitioning: 0,
      stopped: 0,
      playersOnline: 0,
    });
  });
});
