import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getScopedComplaints,
  getScopedStudentIds,
  resolveAdvisorIdForStudent,
} from '@/lib/portal/server';
import type { ComplaintCategory, ComplaintStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_CATEGORIES: ComplaintCategory[] = [
  'academic_grading',
  'missing_result',
  'course_registration',
  'adviser_reassignment',
  'welfare_general',
];

const VALID_STATUSES: ComplaintStatus[] = [
  'open',
  'in_review',
  'resolved',
  'closed',
];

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
      { error: 'Administrators do not have access to student academic complaints.' },
      { status: 403 }
    );
  }

  const complaints = await getScopedComplaints(ctx);
  return NextResponse.json({ complaints });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'student') {
    return NextResponse.json(
      { error: 'Only students may submit academic complaints.' },
      { status: 403 }
    );
  }

  let body: {
    category?: string;
    subject?: string;
    description?: string;
    semesterLabel?: string;
    courseCode?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const category = (body.category || '') as ComplaintCategory;
  if (!VALID_CATEGORIES.includes(category)) {
    return NextResponse.json({ error: 'Select a valid complaint category.' }, { status: 400 });
  }

  const subject = (body.subject || '').trim();
  const description = (body.description || '').trim();
  if (subject.length < 4 || subject.length > 160) {
    return NextResponse.json(
      { error: 'Complaint subject must be between 4 and 160 characters.' },
      { status: 400 }
    );
  }
  if (description.length < 10 || description.length > 2000) {
    return NextResponse.json(
      { error: 'Complaint description must be between 10 and 2,000 characters.' },
      { status: 400 }
    );
  }

  const semesterLabel = (body.semesterLabel || '').trim().slice(0, 80) || null;
  const courseCode =
    (body.courseCode || '').trim().toUpperCase().slice(0, 24) || null;

  const writer = ctx.service ?? ctx.supabase;
  const advisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);

  const { data: inserted, error: insertErr } = await writer
    .from('student_complaints')
    .insert({
      student_id: ctx.userId,
      department_id: ctx.departmentId,
      advisor_id: advisorId,
      category,
      subject,
      description,
      semester_label: semesterLabel,
      course_code: courseCode,
      status: 'open',
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to submit complaint.' },
      { status: 500 }
    );
  }

  const recipients = new Set<string>();
  if (advisorId) recipients.add(advisorId);
  if (ctx.departmentId) {
    const { data: hods } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('department_id', ctx.departmentId)
      .eq('role', 'hod');
    for (const h of hods ?? []) recipients.add(h.id);
  }

  if (recipients.size > 0) {
    await writer.from('notifications').insert(
      Array.from(recipients).map((uid) => ({
        user_id: uid,
        kind: 'system' as const,
        title: `New complaint: ${subject}`,
        body: `${ctx.profile.full_name} (${ctx.profile.matric_no || 'Student'}) submitted a ${category.replace(/_/g, ' ')} ticket.`,
        href: '/dashboard#complaints',
        metadata: {
          complaint_id: inserted.id,
          student_id: ctx.userId,
          category,
        },
      }))
    );
  }

  const complaints = await getScopedComplaints(ctx);
  return NextResponse.json({ ok: true, id: inserted.id, complaints }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (!['lecturer', 'hod', 'dean'].includes(ctx.profile.role)) {
    return NextResponse.json(
      { error: 'Only scoped academic staff may update complaint statuses.' },
      { status: 403 }
    );
  }

  let body: {
    complaintId?: string;
    status?: string;
    resolutionNote?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const complaintId = (body.complaintId || '').trim();
  const status = (body.status || '') as ComplaintStatus;
  const resolutionNote = (body.resolutionNote || '').trim().slice(0, 1500) || null;

  if (!complaintId || !VALID_STATUSES.includes(status)) {
    return NextResponse.json(
      { error: 'Valid complaintId and status are required.' },
      { status: 400 }
    );
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: existing } = await writer
    .from('student_complaints')
    .select('id, student_id, subject')
    .eq('id', complaintId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Complaint not found.' }, { status: 404 });
  }

  const scopedIds = await getScopedStudentIds(ctx);
  if (!scopedIds.includes(existing.student_id)) {
    return NextResponse.json(
      { error: 'You cannot update complaints outside your advising scope.' },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();
  const { error: updateErr } = await writer
    .from('student_complaints')
    .update({
      status,
      resolution_note: resolutionNote,
      resolved_by: ctx.userId,
      resolved_at: status === 'resolved' || status === 'closed' ? now : null,
      updated_at: now,
    })
    .eq('id', complaintId);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  await writer.from('notifications').insert({
    user_id: existing.student_id,
    kind: 'system',
    title: `Complaint ${status.replace(/_/g, ' ')}: ${existing.subject}`,
    body:
      resolutionNote ||
      `Your complaint status was updated to ${status.replace(/_/g, ' ')} by ${ctx.profile.full_name}.`,
    href: '/dashboard#complaints',
    metadata: { complaint_id: complaintId, status },
  });

  const complaints = await getScopedComplaints(ctx);
  return NextResponse.json({ ok: true, complaints });
}
