import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  THEME_PALETTES,
  resolveInitialConsoleLayout,
  resolveInitialTheme,
  resolveInitialThemeFamily,
  type ConsoleLayoutMode,
  type ThemeFamily,
  type ThemeMode,
} from '../utils/palTheme';

interface ThemeContextValue {
  theme: ThemeMode;
  themeFamily: ThemeFamily;
  consoleLayout: ConsoleLayoutMode;
  toggleTheme: () => void;
  setThemeFamily: (family: ThemeFamily) => void;
  setConsoleLayout: (layout: ConsoleLayoutMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  themeFamily: 'pal',
  consoleLayout: 'panel',
  toggleTheme: () => {},
  setThemeFamily: () => {},
  setConsoleLayout: () => {},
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

function getInitialConsoleLayout(): ConsoleLayoutMode {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('consoleLayout') : null;
  return resolveInitialConsoleLayout(stored);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [themeFamily, setThemeFamilyState] = useState<ThemeFamily>(getInitialThemeFamily);
  const [consoleLayout, setConsoleLayoutState] =
    useState<ConsoleLayoutMode>(getInitialConsoleLayout);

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

  useEffect(() => {
    localStorage.setItem('consoleLayout', consoleLayout);
  }, [consoleLayout]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  const setThemeFamily = (family: ThemeFamily) => setThemeFamilyState(family);
  const setConsoleLayout = (layout: ConsoleLayoutMode) => setConsoleLayoutState(layout);

  return (
    <ThemeContext.Provider
      value={{ theme, themeFamily, consoleLayout, toggleTheme, setThemeFamily, setConsoleLayout }}
    >
      {children}
    </ThemeContext.Provider>
  );
}
