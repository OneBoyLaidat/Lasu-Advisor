import { NextResponse } from 'next/server';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Administrator access required.' },
      { status: 403 }
    );
  }

  const data = await getAdminStaffManagementData(ctx);
  return NextResponse.json({ stats: data.stats });
}
