import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { Theme as AstryxTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { getDB } from '../lib/db';

interface ThemeContextValue {
  theme: string;
  isDark: boolean;
  setTheme: (name: string) => Promise<void>;
  toggleDark: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = 'theme';
const DEFAULT_THEME = 'light';

async function persistTheme(name: string) {
  try {
    localStorage.setItem(STORAGE_KEY, name);
    const db = await getDB();
    await db.put('settings', { key: 'theme', value: name });
  } catch {}
}

function getInitialTheme(): string {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {}
  return DEFAULT_THEME;
}

function applyTheme(name: string) {
  const root = document.documentElement;
  root.setAttribute('data-theme', name);
  root.style.colorScheme = name === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState(getInitialTheme);

  const syncTheme = useCallback(async (name: string) => {
    applyTheme(name);
    setThemeState(name);
    await persistTheme(name);
  }, []);

  const setTheme = useCallback(async (name: string) => {
    const normalized = name === 'dark' ? 'dark' : 'light';
    await syncTheme(normalized);
  }, [syncTheme]);

  const toggleDark = useCallback(async () => {
    await syncTheme(theme === 'dark' ? 'light' : 'dark');
  }, [theme, syncTheme]);

  useEffect(() => {
    applyTheme(theme);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) {
        syncTheme(mq.matches ? 'dark' : 'light');
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [syncTheme]);

  const value = useMemo(() => ({
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleDark,
  }), [theme, setTheme, toggleDark]);

  return (
    <ThemeContext.Provider value={value}>
      <AstryxTheme theme={neutralTheme} mode={value.isDark ? "dark" : "light"}>{children}</AstryxTheme>
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
