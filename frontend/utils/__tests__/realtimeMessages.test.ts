import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseRealtimeMessage } from '../api/realtimeMessages.ts';

describe('parseRealtimeMessage', () => {
  it('accepts known realtime message types', () => {
    const res = parseRealtimeMessage({ type: 'servers:updated', server: { id: 1 } });
    assert.equal(res.ok, true);
    assert.equal(res.knownType, true);
    assert.equal(res.message?.type, 'servers:updated');
  });

  it('accepts unknown string types with knownType=false', () => {
    const res = parseRealtimeMessage({ type: 'custom:future-event' });
    assert.equal(res.ok, true);
    assert.equal(res.knownType, false);
  });

  it('rejects non-objects and frames missing a string type', () => {
    assert.equal(parseRealtimeMessage(null).ok, false);
    assert.equal(parseRealtimeMessage('hello').ok, false);
    assert.equal(parseRealtimeMessage({}).ok, false);
    assert.equal(parseRealtimeMessage({ type: 123 }).ok, false);
  });
});
