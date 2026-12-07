import { redirect } from 'next/navigation';
import {
  getAuthenticatedPortalContext,
  getDashboardOverviewData,
} from '@/lib/portal/server';
import { DashboardView } from '@/components/dashboard-view';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ scheduleWith?: string }>;
}) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }

  const [data, resolvedParams] = await Promise.all([
    getDashboardOverviewData(ctx),
    searchParams,
  ]);

  return (
    <DashboardView
      profile={ctx.profile}
      kpis={data.kpis}
      studentOverview={data.studentOverview}
      atRiskStudents={data.atRiskStudents}
      cohortResults={data.cohortResults}
      initialMeetings={data.meetings}
      advisingStudents={data.advisingStudents}
      scopedDepartments={data.scopedDepartments}
      recentScans={data.recentScans}
      complaints={data.complaints}
      adviserRemarks={data.adviserRemarks}
      adminData={data.adminData}
      deanData={data.deanData}
      hodCohorts={data.hodCohorts}
      initialScheduleWith={resolvedParams?.scheduleWith ?? null}
    />
  );
}
