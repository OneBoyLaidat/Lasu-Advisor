import { redirect } from 'next/navigation';
import { getAuthenticatedPortalContext } from '@/lib/portal/server';
import { AppShell } from '@/components/app-shell';
import { PortalShell } from '@/components/portal-shell';
import { Icon } from '@/components/icons';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }

  if (ctx.incomplete) {
    return (
      <AppShell brandHref="/">
        <main className="page">
          <section
            className="card panel"
            style={{ maxWidth: 580, margin: '36px auto' }}
          >
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="alert" size={20} />
                </div>
                <div>
                  <h1 className="panel-title">Account profile incomplete</h1>
                  <p className="panel-copy">
                    Your authentication session is active, but your institutional
                    profile record could not be loaded.
                  </p>
                </div>
              </div>
            </div>
            <p className="dash-subtitle">
              Apply the latest Supabase migrations and verify that your account
              exists in <code>public.profiles</code>.
            </p>
            {ctx.profileErrorMessage ? (
              <div className="notice error" role="alert">
                <Icon name="alert" size={16} />
                <span>Database diagnostic: {ctx.profileErrorMessage}</span>
              </div>
            ) : null}
            <div className="card-actions">
              <form action="/api/auth/signout" method="post">
                <button type="submit" className="primary-button">
                  <Icon name="logout" size={16} />
                  <span>Sign out and return to login</span>
                </button>
              </form>
            </div>
          </section>
        </main>
      </AppShell>
    );
  }

  return (
    <PortalShell
      profile={ctx.profile}
      initialNotifications={ctx.notifications}
      initialUnreadNotifications={ctx.unreadNotificationsCount}
      initialUnreadMessages={ctx.unreadMessagesCount}
    >
      {children}
    </PortalShell>
  );
}
