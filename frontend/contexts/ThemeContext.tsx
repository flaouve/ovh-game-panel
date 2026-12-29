import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  THEME_PALETTES,
  resolveInitialTheme,
  resolveInitialThemeFamily,
  type ThemeFamily,
  type ThemeMode,
} from '../utils/palTheme';

interface ThemeContextValue {
  theme: ThemeMode;
  themeFamily: ThemeFamily;
  toggleTheme: () => void;
  setThemeFamily: (family: ThemeFamily) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  themeFamily: 'pal',
  toggleTheme: () => {},
  setThemeFamily: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function getInitialTheme(): ThemeMode {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('theme') : null;
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  return resolveInitialTheme(stored, prefersDark);
}

function getInitialThemeFamily(): ThemeFamily {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('themeFamily') : null;
  return resolveInitialThemeFamily(stored);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [themeFamily, setThemeFamilyState] = useState<ThemeFamily>(getInitialThemeFamily);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-theme', themeFamily);
    localStorage.setItem('theme', theme);
    localStorage.setItem('themeFamily', themeFamily);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_PALETTES[themeFamily][theme].bg);
    }
  }, [theme, themeFamily]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  const setThemeFamily = (family: ThemeFamily) => setThemeFamilyState(family);

  return (
    <ThemeContext.Provider value={{ theme, themeFamily, toggleTheme, setThemeFamily }}>
      {children}
    </ThemeContext.Provider>
  );
}
