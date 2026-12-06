import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getResultsPageData,
  getStudentResultScans,
} from '@/lib/portal/server';
import {
  handleStudentResultUpload,
  type ResultUploadBody,
} from '@/lib/portal/result-upload';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role === 'admin') {
    return NextResponse.json(
      { error: 'Administrators do not have access to student academic results.' },
      { status: 403 }
    );
  }

  const [data, recentScans] = await Promise.all([
    getResultsPageData(ctx),
    ctx.profile.role === 'student'
      ? getStudentResultScans(ctx, ctx.userId)
      : Promise.resolve([]),
  ]);
  return NextResponse.json({ ...data, recentScans });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let body: ResultUploadBody;
  try {
    body = (await request.json()) as ResultUploadBody;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  return handleStudentResultUpload(ctx, body);
}
