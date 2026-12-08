import { redirect } from 'next/navigation';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';
import { StaffManagementView } from '@/components/staff-management-view';

export const dynamic = 'force-dynamic';

export default async function StaffManagementPage() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }
  if (ctx.profile.role !== 'admin') {
    redirect('/dashboard');
  }

  const data = await getAdminStaffManagementData(ctx);
  return (
    <StaffManagementView
      currentUserId={ctx.userId}
      initialStats={data.stats}
      initialStaff={data.staff}
      faculties={data.faculties}
      departments={data.departments}
      classes={data.classes}
    />
  );
}
