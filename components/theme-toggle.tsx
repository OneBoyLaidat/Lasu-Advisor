'use client';

import { useEffect, useState } from 'react';
import { Icon } from './icons';

type Theme = 'dark' | 'light';

export function ThemeToggle({ showLabel = false }: { showLabel?: boolean }) {
  const [theme, setTheme] = useState<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const current =
      document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    setTheme(current);
    setMounted(true);
  }, []);

  function toggle() {
    setTheme((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem('lasu-theme', next);
      } catch {
        // Ignore storage errors in restricted contexts.
      }
      return next;
    });
  }

  const isDark = !mounted || theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to night mode';

  return (
    <button
      type="button"
      className={showLabel ? 'theme-pill' : 'icon-button'}
      onClick={toggle}
      aria-label={label}
      aria-pressed={!isDark}
      title={label}
    >
      <Icon name={isDark ? 'sun' : 'moon'} size={17} />
      {showLabel ? (
        <span>{isDark ? 'Light' : 'Night'}</span>
      ) : null}
    </button>
  );
}
