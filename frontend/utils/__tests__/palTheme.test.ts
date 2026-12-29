import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAL_PALETTE,
  contrastRatio,
  resolveInitialTheme,
  getChartColors,
} from '../palTheme.ts';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

describe('PAL_PALETTE', () => {
  it('defines valid 6-digit hex values for light and dark core tokens', () => {
    for (const mode of ['light', 'dark'] as const) {
      const tokens = PAL_PALETTE[mode];
      assert.ok(tokens, `missing ${mode} palette`);
      for (const [key, value] of Object.entries(tokens)) {
        assert.match(value, HEX_RE, `${mode}.${key} (${value}) must be a 6-digit hex color`);
      }
    }
  });

  it('meets WCAG AA contrast for primary text on base, card, and elevated surfaces', () => {
    for (const mode of ['light', 'dark'] as const) {
      const t = PAL_PALETTE[mode];
      assert.ok(
        contrastRatio(t.text, t.bg) >= 4.5,
        `${mode} text/bg contrast too low: ${contrastRatio(t.text, t.bg).toFixed(2)}`
      );
      assert.ok(
        contrastRatio(t.text, t.card) >= 4.5,
        `${mode} text/card contrast too low: ${contrastRatio(t.text, t.card).toFixed(2)}`
      );
      assert.ok(
        contrastRatio(t.text, t.elevated) >= 4.5,
        `${mode} text/elevated contrast too low: ${contrastRatio(t.text, t.elevated).toFixed(2)}`
      );
      assert.ok(
        contrastRatio(t.textMuted, t.card) >= 4.5,
        `${mode} textMuted/card contrast too low: ${contrastRatio(t.textMuted, t.card).toFixed(2)}`
      );
    }
  });

  it('meets WCAG AA contrast for primary button foreground on primary button fill', () => {
    for (const mode of ['light', 'dark'] as const) {
      const t = PAL_PALETTE[mode];
      const ratio = contrastRatio(t.primaryForeground, t.primary);
      assert.ok(ratio >= 4.5, `${mode} primary button contrast too low: ${ratio.toFixed(2)}`);
    }
  });
});

describe('resolveInitialTheme', () => {
  it('returns stored value when valid', () => {
    assert.equal(resolveInitialTheme('dark', false), 'dark');
    assert.equal(resolveInitialTheme('light', true), 'light');
  });

  it('falls back to system preference when storage is empty or invalid', () => {
    assert.equal(resolveInitialTheme(null, true), 'dark');
    assert.equal(resolveInitialTheme(null, false), 'light');
    assert.equal(resolveInitialTheme('sepia', true), 'dark');
  });
});

describe('getChartColors', () => {
  it('returns distinct botanical chart colors for light and dark modes', () => {
    const light = getChartColors('light');
    const dark = getChartColors('dark');
    assert.match(light.cpu, HEX_RE);
    assert.match(light.ram, HEX_RE);
    assert.match(light.disk, HEX_RE);
    assert.match(light.networkIn, HEX_RE);
    assert.match(light.networkOut, HEX_RE);
    assert.notEqual(light.cpu, light.networkOut);
    assert.notEqual(dark.cpu, dark.networkOut);
  });
});
