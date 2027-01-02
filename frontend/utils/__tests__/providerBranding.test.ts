import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveDisplayProvider } from '../providerBranding.ts';

describe('resolveDisplayProvider', () => {
  it('returns pal for SCP:SL catalog ids and pal-game-images docker refs', () => {
    assert.equal(
      resolveDisplayProvider({ provider: 'ovhcloud', catalogId: 'scp-sl' }),
      'pal'
    );
    assert.equal(
      resolveDisplayProvider({ provider: 'ovhcloud', catalogId: 'scp-sl-exiled' }),
      'pal'
    );
    assert.equal(
      resolveDisplayProvider({ provider: 'ovhcloud', catalogId: 'pal-minecraft' }),
      'pal'
    );
    assert.equal(
      resolveDisplayProvider({
        provider: 'ovhcloud',
        dockerImage: 'ghcr.io/flaouve/pal-game-images-scp-sl:sha-478e104',
      }),
      'pal'
    );
    assert.equal(
      resolveDisplayProvider({
        provider: 'ovhcloud',
        metadataJson: JSON.stringify({ family: 'scp-sl' }),
      }),
      'pal'
    );
  });

  it('preserves ovhcloud, linuxgsm, external, and pal providers for other games', () => {
    assert.equal(
      resolveDisplayProvider({ provider: 'ovhcloud', catalogId: 'minecraft-paper' }),
      'ovhcloud'
    );
    assert.equal(resolveDisplayProvider({ provider: 'linuxgsm', catalogId: 'scpsl' }), 'linuxgsm');
    assert.equal(resolveDisplayProvider({ provider: 'external' }), 'external');
    assert.equal(resolveDisplayProvider({ provider: 'pal' }), 'pal');
  });

  it('handles malformed metadataJson gracefully', () => {
    assert.equal(
      resolveDisplayProvider({ provider: 'ovhcloud', metadataJson: '{not-json' }),
      'ovhcloud'
    );
  });
});
