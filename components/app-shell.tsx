'use client';

import { useEffect, useState } from 'react';
import { Brand } from './brand';
import { Icon, type IconName } from './icons';
import { ThemeToggle } from './theme-toggle';

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
};

type AppShellProps = {
  children: React.ReactNode;
  navItems?: NavItem[];
  brandHref?: string;
  userBadge?: {
    name: string;
    role: string;
  };
  onSignOut?: () => void;
  signingOut?: boolean;
};

export function AppShell({
  children,
  navItems = [],
  brandHref = '/',
  userBadge,
  onSignOut,
  signingOut = false,
}: AppShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Brand href={brandHref} size="md" />

          {navItems.length > 0 ? (
            <nav
              className={`topnav ${menuOpen ? 'nav-open' : ''}`}
              aria-label="Primary navigation"
            >
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="nav-link"
                  onClick={() => setMenuOpen(false)}
                >
                  <Icon name={item.icon} size={15} />
                  <span>{item.label}</span>
                </a>
              ))}
              {onSignOut ? (
                <button
                  type="button"
                  className="nav-link nav-signout-mobile"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  disabled={signingOut}
                >
                  <Icon name="logout" size={15} />
                  <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
                </button>
              ) : null}
            </nav>
          ) : null}

          <div className="top-actions">
            {userBadge ? (
              <div className="topbar-user" title={`${userBadge.name} (${userBadge.role})`}>
                <span className="topbar-user-dot" aria-hidden="true" />
                <span className="topbar-user-name">{userBadge.name}</span>
                <span className="topbar-user-role">{userBadge.role}</span>
              </div>
            ) : null}

            <ThemeToggle showLabel />

            {onSignOut ? (
              <button
                type="button"
                className="secondary-button topbar-signout"
                onClick={onSignOut}
                disabled={signingOut}
              >
                <Icon name="logout" size={15} />
                <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
              </button>
            ) : null}

            {navItems.length > 0 ? (
              <button
                type="button"
                className="mobile-menu icon-button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={menuOpen}
              >
                <Icon name={menuOpen ? 'x' : 'menu'} size={18} />
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="app-content">{children}</div>
    </div>
  );
}
