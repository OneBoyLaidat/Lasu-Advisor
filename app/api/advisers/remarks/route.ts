import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getScopedAdviserRemarks,
  getScopedStudentIds,
} from '@/lib/portal/server';
import type { InterventionType } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_INTERVENTIONS: InterventionType[] = [
  'carryover_retake',
  'recovery_meeting',
  'workload_adjustment',
  'missing_result_follow_up',
  'commendation',
  'general_guidance',
];

export async function GET(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role === 'admin') {
    return NextResponse.json(
      { error: 'Administrators do not have access to student academic remarks.' },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  const studentId = url.searchParams.get('studentId') || undefined;
  const remarks = await getScopedAdviserRemarks(ctx, studentId);
  return NextResponse.json({ remarks });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (!['lecturer', 'hod', 'dean'].includes(ctx.profile.role)) {
    return NextResponse.json(
      { error: 'Only Level Advisors, HODs, or Deans may record adviser remarks.' },
      { status: 403 }
    );
  }

  let body: {
    studentId?: string;
    interventionType?: string;
    remark?: string;
    session?: string;
    semester?: number;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const studentId = (body.studentId || '').trim();
  const interventionType = (body.interventionType || '') as InterventionType;
  const remark = (body.remark || '').trim();

  if (!studentId || !VALID_INTERVENTIONS.includes(interventionType)) {
    return NextResponse.json(
      { error: 'Valid student and intervention type are required.' },
      { status: 400 }
    );
  }
  if (remark.length < 6 || remark.length > 1500) {
    return NextResponse.json(
      { error: 'Remark must be between 6 and 1,500 characters.' },
      { status: 400 }
    );
  }

  const scopedIds = await getScopedStudentIds(ctx);
  if (!scopedIds.includes(studentId)) {
    return NextResponse.json(
      { error: 'Selected student is outside your advising scope.' },
      { status: 403 }
    );
  }

  const session =
    body.session && /^\d{4}\/\d{4}$/.test(body.session) ? body.session : null;
  const semester =
    body.semester === 1 || body.semester === 2 ? body.semester : null;

  const writer = ctx.service ?? ctx.supabase;
  const { data: inserted, error: insertErr } = await writer
    .from('adviser_remarks')
    .insert({
      student_id: studentId,
      author_id: ctx.userId,
      intervention_type: interventionType,
      remark,
      session,
      semester,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to save adviser remark.' },
      { status: 500 }
    );
  }

  await writer.from('notifications').insert({
    user_id: studentId,
    kind: 'system',
    title: `Adviser remark from ${ctx.profile.full_name}`,
    body: remark.slice(0, 180),
    href: '/dashboard#remarks',
    metadata: { remark_id: inserted.id, intervention_type: interventionType },
  });

  const remarks = await getScopedAdviserRemarks(ctx);
  return NextResponse.json({ ok: true, id: inserted.id, remarks }, { status: 201 });
}
