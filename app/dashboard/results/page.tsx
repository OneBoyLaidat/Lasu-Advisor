import { redirect } from 'next/navigation';
import {
  getAuthenticatedPortalContext,
  getResultsPageData,
  getStudentResultScans,
} from '@/lib/portal/server';
import { ResultsView } from '@/components/results-view';

export const dynamic = 'force-dynamic';

export default async function ResultsPage() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }
  if (ctx.profile.role === 'admin') {
    redirect('/dashboard/staff');
  }

  const [data, recentScans] = await Promise.all([
    getResultsPageData(ctx),
    ctx.profile.role === 'student'
      ? getStudentResultScans(ctx, ctx.userId)
      : Promise.resolve([]),
  ]);

  return (
    <ResultsView
      profile={ctx.profile}
      initialOverview={data.studentOverview}
      initialCohortResults={data.cohortResults}
      initialScans={recentScans}
    />
  );
}
