import { redirect } from 'next/navigation';
import { getAuthenticatedPortalContext } from '@/lib/portal/server';
import { ProfileView } from '@/components/profile-view';

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }

  return (
    <ProfileView
      profile={ctx.profile}
      initialNotifications={ctx.notifications}
    />
  );
}
