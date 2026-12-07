import { redirect } from 'next/navigation';
import {
  getAuthenticatedPortalContext,
  getHodCohortManagementData,
} from '@/lib/portal/server';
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

  const hodCohorts =
    ctx.profile.role === 'hod' ? await getHodCohortManagementData(ctx) : null;

  return (
    <ProfileView
      profile={ctx.profile}
      initialNotifications={ctx.notifications}
      initialHodCohorts={
        hodCohorts
          ? {
              levels: hodCohorts.levels,
              advisors: hodCohorts.advisors,
              classCoverage: hodCohorts.classCoverage,
              lecturerRoster: hodCohorts.lecturerRoster,
              lecturerPerformance: hodCohorts.lecturerPerformance,
            }
          : null
      }
    />
  );
}
