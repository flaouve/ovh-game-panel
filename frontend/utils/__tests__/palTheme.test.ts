import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAL_PALETTE,
  CATPPUCCIN_PALETTE,
  THEME_PALETTES,
  contrastRatio,
  resolveInitialTheme,
  resolveInitialThemeFamily,
  resolveInitialConsoleLayout,
  getChartColors,
} from '../palTheme.ts';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

describe('THEME_PALETTES (Pal + Catppuccin)', () => {
  it('defines valid 6-digit hex values for all theme families and modes', () => {
    for (const family of ['pal', 'catppuccin'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const tokens = THEME_PALETTES[family][mode];
        assert.ok(tokens, `missing ${family}.${mode} palette`);
        for (const [key, value] of Object.entries(tokens)) {
          assert.match(value, HEX_RE, `${family}.${mode}.${key} (${value}) must be a 6-digit hex color`);
        }
      }
    }
    assert.deepEqual(THEME_PALETTES.pal, PAL_PALETTE);
    assert.deepEqual(THEME_PALETTES.catppuccin, CATPPUCCIN_PALETTE);
  });

  it('meets WCAG AA contrast for primary and muted text across all palettes', () => {
    for (const family of ['pal', 'catppuccin'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const t = THEME_PALETTES[family][mode];
        assert.ok(
          contrastRatio(t.text, t.bg) >= 4.5,
          `${family}.${mode} text/bg contrast too low: ${contrastRatio(t.text, t.bg).toFixed(2)}`
        );
        assert.ok(
          contrastRatio(t.text, t.card) >= 4.5,
          `${family}.${mode} text/card contrast too low: ${contrastRatio(t.text, t.card).toFixed(2)}`
        );
        assert.ok(
          contrastRatio(t.text, t.elevated) >= 4.5,
          `${family}.${mode} text/elevated contrast too low: ${contrastRatio(t.text, t.elevated).toFixed(2)}`
        );
        assert.ok(
          contrastRatio(t.textMuted, t.card) >= 4.5,
          `${family}.${mode} textMuted/card contrast too low: ${contrastRatio(t.textMuted, t.card).toFixed(2)}`
        );
      }
    }
  });

  it('meets WCAG AA contrast for primary button foreground on primary button fill', () => {
    for (const family of ['pal', 'catppuccin'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const t = THEME_PALETTES[family][mode];
        const ratio = contrastRatio(t.primaryForeground, t.primary);
        assert.ok(ratio >= 4.5, `${family}.${mode} primary button contrast too low: ${ratio.toFixed(2)}`);
      }
    }
  });
});

describe('resolveInitialTheme & resolveInitialThemeFamily', () => {
  it('returns stored mode when valid and falls back to system preference', () => {
    assert.equal(resolveInitialTheme('dark', false), 'dark');
    assert.equal(resolveInitialTheme('light', true), 'light');
    assert.equal(resolveInitialTheme(null, true), 'dark');
    assert.equal(resolveInitialTheme(null, false), 'light');
    assert.equal(resolveInitialTheme('sepia', true), 'dark');
  });

  it('returns stored theme family when valid and defaults to pal', () => {
    assert.equal(resolveInitialThemeFamily('catppuccin'), 'catppuccin');
    assert.equal(resolveInitialThemeFamily('pal'), 'pal');
    assert.equal(resolveInitialThemeFamily(null), 'pal');
    assert.equal(resolveInitialThemeFamily('unknown'), 'pal');
  });

  it('returns stored console layout when valid and defaults to panel', () => {
    assert.equal(resolveInitialConsoleLayout('modal'), 'modal');
    assert.equal(resolveInitialConsoleLayout('panel'), 'panel');
    assert.equal(resolveInitialConsoleLayout(null), 'panel');
    assert.equal(resolveInitialConsoleLayout('floating'), 'panel');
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
