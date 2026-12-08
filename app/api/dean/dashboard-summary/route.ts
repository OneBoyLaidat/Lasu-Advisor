import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getDeanDashboardData,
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
  if (ctx.profile.role !== 'dean') {
    return NextResponse.json(
      { error: 'Faculty Dean access required.' },
      { status: 403 }
    );
  }
  if (!ctx.facultyId) {
    return NextResponse.json(
      { error: 'Your Dean profile is not assigned to a faculty.' },
      { status: 409 }
    );
  }

  const data = await getDeanDashboardData(ctx);
  return NextResponse.json({
    summary: data.summary,
    departments: data.scopedDepartments,
    classCoverage: data.classCoverage,
    lecturerRoster: data.lecturerRoster,
    departmentCards: data.departmentCards,
    departmentStudents: data.departmentStudents,
  });
}
