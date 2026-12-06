'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { NotificationItem } from '@/lib/types';
import { Brand } from './brand';
import { Icon, type IconName } from './icons';
import { ThemeToggle } from './theme-toggle';

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
};

type AppShellProps = {
  children: React.ReactNode;
  navItems?: NavItem[];
  brandHref?: string;
  userBadge?: {
    name: string;
    role: string;
  };
  notifications?: NotificationItem[];
  unreadNotificationsCount?: number;
  onMarkNotificationsRead?: () => void;
  onSignOut?: () => void;
  signingOut?: boolean;
};

export function AppShell({
  children,
  navItems = [],
  brandHref = '/',
  userBadge,
  notifications = [],
  unreadNotificationsCount = 0,
  onMarkNotificationsRead,
  onSignOut,
  signingOut = false,
}: AppShellProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function isNavActive(href: string) {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname === href || pathname.startsWith(`${href}/`);
  }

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
              {navItems.map((item) => {
                const active = isNavActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    className={`nav-link ${active ? 'is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon name={item.icon} size={15} />
                    <span>{item.label}</span>
                    {item.badge && item.badge > 0 ? (
                      <span className="nav-badge">{item.badge}</span>
                    ) : null}
                  </Link>
                );
              })}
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

            {userBadge ? (
              <div className="notif-wrap">
                <button
                  type="button"
                  className="icon-button notif-trigger"
                  aria-label="In-app notifications"
                  aria-expanded={notifOpen}
                  onClick={() => setNotifOpen((prev) => !prev)}
                >
                  <Icon name="bell" size={17} />
                  {unreadNotificationsCount > 0 ? (
                    <span className="notif-dot">{unreadNotificationsCount}</span>
                  ) : null}
                </button>

                {notifOpen ? (
                  <div className="notif-popover card-elevated" role="dialog" aria-label="Notifications">
                    <div className="notif-popover-header">
                      <strong>Notifications</strong>
                      {unreadNotificationsCount > 0 && onMarkNotificationsRead ? (
                        <button
                          type="button"
                          className="field-action-link"
                          onClick={onMarkNotificationsRead}
                        >
                          Mark all read
                        </button>
                      ) : null}
                    </div>
                    {notifications.length === 0 ? (
                      <div className="notif-empty">No notifications yet.</div>
                    ) : (
                      <div className="notif-list">
                        {notifications.slice(0, 6).map((n) => (
                          <Link
                            key={n.id}
                            href={n.href || '/dashboard/profile'}
                            className={`notif-item ${!n.read_at ? 'is-unread' : ''}`}
                            onClick={() => setNotifOpen(false)}
                          >
                            <div className="notif-item-top">
                              <strong>{n.title}</strong>
                              <time dateTime={n.created_at}>
                                {new Date(n.created_at).toLocaleDateString()}
                              </time>
                            </div>
                            <p>{n.body}</p>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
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

      {navItems.length > 0 ? (
        <nav className="mobile-bottom-nav" aria-label="Mobile page navigation">
          {navItems.map((item) => {
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                className={`mobile-bottom-link ${active ? 'is-active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <span className="mobile-bottom-icon">
                  <Icon name={item.icon} size={18} />
                  {item.badge && item.badge > 0 ? (
                    <span className="mobile-bottom-badge">{item.badge}</span>
                  ) : null}
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
