import { redirect } from 'next/navigation';
import {
  getAuthenticatedPortalContext,
  getDashboardKpis,
} from '@/lib/portal/server';
import { DashboardView } from '@/components/dashboard-view';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }

  const kpis = await getDashboardKpis(ctx);
  return <DashboardView profile={ctx.profile} kpis={kpis} />;
}
