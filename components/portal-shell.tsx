'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type { NotificationItem, Profile } from '@/lib/types';
import { AppShell, type NavItem } from './app-shell';

export function PortalShell({
  profile,
  initialNotifications,
  initialUnreadNotifications,
  initialUnreadMessages,
  children,
}: {
  profile: Profile;
  initialNotifications: NotificationItem[];
  initialUnreadNotifications: number;
  initialUnreadMessages: number;
  children: React.ReactNode;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const [notifications, setNotifications] = useState(initialNotifications);
  const [unreadNotifications, setUnreadNotifications] = useState(
    initialUnreadNotifications
  );

  const navItems: NavItem[] = [
    { href: '/dashboard', label: 'Dashboard', icon: 'layers' },
    {
      href: '/dashboard/messages',
      label: 'Messages',
      icon: 'message',
      badge: initialUnreadMessages,
    },
    profile.role === 'admin'
      ? { href: '/dashboard/staff', label: 'Staff', icon: 'users' }
      : { href: '/dashboard/results', label: 'Results', icon: 'fileText' },
    { href: '/dashboard/profile', label: 'Profile', icon: 'settings' },
  ];

  async function handleSignOut() {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.assign('/');
  }

  async function handleMarkNotificationsRead() {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? now })));
    setUnreadNotifications(0);
    await fetch('/api/portal/notifications', { method: 'PATCH' });
  }

  return (
    <AppShell
      navItems={navItems}
      brandHref="/dashboard"
      userBadge={{ name: profile.full_name, role: profile.role }}
      notifications={notifications}
      unreadNotificationsCount={unreadNotifications}
      onMarkNotificationsRead={handleMarkNotificationsRead}
      onSignOut={handleSignOut}
      signingOut={signingOut}
    >
      {children}
    </AppShell>
  );
}
