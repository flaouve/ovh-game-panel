export type ThemeMode = 'light' | 'dark';
export type ThemeFamily = 'pal' | 'catppuccin';
export type ConsoleLayoutMode = 'panel' | 'modal';

export const CONSOLE_LAYOUTS: Array<{
  id: ConsoleLayoutMode;
  label: string;
}> = [
  { id: 'panel', label: 'Bottom panel' },
  { id: 'modal', label: 'Mini modal' },
];

export const THEME_FAMILIES: Array<{
  id: ThemeFamily;
  label: string;
  swatch: string;
  description: string;
}> = [
  { id: 'pal', label: 'Pal', swatch: '#4da820', description: 'Sage & leaf green' },
  { id: 'catppuccin', label: 'Catppuccin', swatch: '#cba6f7', description: 'Latte & Mocha' },
];

export interface PalColorTokens {
  bg: string;
  card: string;
  elevated: string;
  input: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  accent: string;
  accentSoft: string;
  carrot: string;
  danger: string;
}

export const PAL_PALETTE: Record<ThemeMode, PalColorTokens> = {
  light: {
    bg: '#f2f6f0',
    card: '#ffffff',
    elevated: '#e8f0e4',
    input: '#f7faf5',
    border: '#d1decb',
    text: '#172416',
    textMuted: '#4a5f48',
    primary: '#2b6e19',
    primaryHover: '#225813',
    primaryForeground: '#ffffff',
    accent: '#4da820',
    accentSoft: '#e4f3dc',
    carrot: '#d46917',
    danger: '#c92a2a',
  },
  dark: {
    bg: '#0e150f',
    card: '#151f16',
    elevated: '#1d2b1f',
    input: '#111a12',
    border: '#2a3c2c',
    text: '#eaf3e8',
    textMuted: '#98ad96',
    primary: '#63cf2f',
    primaryHover: '#7ee04b',
    primaryForeground: '#0c1a0a',
    accent: '#8ae83a',
    accentSoft: '#1f361b',
    carrot: '#f59b42',
    danger: '#f87171',
  },
};

// Catppuccin Latte (light) & Mocha (dark)
export const CATPPUCCIN_PALETTE: Record<ThemeMode, PalColorTokens> = {
  light: {
    bg: '#eff1f5',
    card: '#ffffff',
    elevated: '#e6e9ef',
    input: '#f5f7fa',
    border: '#ccd0da',
    text: '#4c4f69',
    textMuted: '#5c5f77',
    primary: '#7c2ee0',
    primaryHover: '#6a23c7',
    primaryForeground: '#ffffff',
    accent: '#7287fd',
    accentSoft: '#ece4fd',
    carrot: '#d95409',
    danger: '#d20f39',
  },
  dark: {
    bg: '#1e1e2e',
    card: '#242437',
    elevated: '#313244',
    input: '#181825',
    border: '#45475a',
    text: '#cdd6f4',
    textMuted: '#a6adc8',
    primary: '#cba6f7',
    primaryHover: '#d8bcf9',
    primaryForeground: '#1e1e2e',
    accent: '#b4befe',
    accentSoft: '#352b4f',
    carrot: '#fab387',
    danger: '#f38ba8',
  },
};

export const THEME_PALETTES: Record<ThemeFamily, Record<ThemeMode, PalColorTokens>> = {
  pal: PAL_PALETTE,
  catppuccin: CATPPUCCIN_PALETTE,
};

function channelToLinear(hexPair: string): number {
  const s = parseInt(hexPair, 16) / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = channelToLinear(clean.slice(0, 2));
  const g = channelToLinear(clean.slice(2, 4));
  const b = channelToLinear(clean.slice(4, 6));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex);
  const l2 = relativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function resolveInitialTheme(
  storedValue: string | null | undefined,
  prefersDark: boolean
): ThemeMode {
  if (storedValue === 'light' || storedValue === 'dark') {
    return storedValue;
  }
  return prefersDark ? 'dark' : 'light';
}

export function resolveInitialThemeFamily(storedValue: string | null | undefined): ThemeFamily {
  if (storedValue === 'catppuccin' || storedValue === 'pal') {
    return storedValue;
  }
  return 'pal';
}

export function resolveInitialConsoleLayout(
  storedValue: string | null | undefined
): ConsoleLayoutMode {
  if (storedValue === 'modal' || storedValue === 'panel') {
    return storedValue;
  }
  return 'panel';
}

export function getChartColors(mode: ThemeMode) {
  if (mode === 'dark') {
    return {
      cpu: '#7ee04b',
      ram: '#34d399',
      disk: '#38bdf8',
      networkIn: '#a3e635',
      networkOut: '#f59b42',
    };
  }
  return {
    cpu: '#2b6e19',
    ram: '#0d9488',
    disk: '#0284c7',
    networkIn: '#65a30d',
    networkOut: '#d46917',
  };
}
