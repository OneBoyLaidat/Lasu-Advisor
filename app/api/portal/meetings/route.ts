import { NextResponse } from 'next/server';
import {
  getAdvisingMeetings,
  getAuthenticatedPortalContext,
  getScopedStudentIds,
  resolveAdvisorIdForStudent,
} from '@/lib/portal/server';
import type { MeetingMode, MeetingStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json({ meetings });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let body: {
    studentId?: string;
    title?: string;
    agenda?: string;
    meetingMode?: MeetingMode;
    locationOrLink?: string;
    scheduledFor?: string;
    durationMinutes?: number;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const title = (body.title || '').trim();
  if (title.length < 3 || title.length > 160) {
    return NextResponse.json(
      { error: 'Meeting topic must be between 3 and 160 characters.' },
      { status: 400 }
    );
  }

  const meetingMode: MeetingMode =
    body.meetingMode === 'virtual' ? 'virtual' : 'in_person';
  const scheduledDate = body.scheduledFor ? new Date(body.scheduledFor) : null;
  if (!scheduledDate || Number.isNaN(scheduledDate.getTime())) {
    return NextResponse.json(
      { error: 'Please select a valid date and time for the meeting.' },
      { status: 400 }
    );
  }

  const duration = Number.isFinite(body.durationMinutes)
    ? Math.max(15, Math.min(180, Number(body.durationMinutes)))
    : 30;
  const agenda = (body.agenda || '').trim().slice(0, 1000) || null;
  const locationOrLink = (body.locationOrLink || '').trim().slice(0, 240) || null;

  let studentId = ctx.userId;
  let advisorId: string | null = null;
  let initialStatus: MeetingStatus = 'requested';

  if (ctx.profile.role === 'student') {
    advisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);
    if (!advisorId) {
      return NextResponse.json(
        {
          error:
            'You do not have an assigned level advisor yet. Ask your Head of Department to assign one before booking.',
        },
        { status: 409 }
      );
    }
    initialStatus = 'requested';
  } else {
    const requestedStudentId = (body.studentId || '').trim();
    if (!requestedStudentId) {
      return NextResponse.json(
        { error: 'Select an assigned student to schedule a meeting with.' },
        { status: 400 }
      );
    }

    const scopedIds = await getScopedStudentIds(ctx);
    if (!scopedIds.includes(requestedStudentId)) {
      return NextResponse.json(
        { error: 'Selected student is outside your advising scope.' },
        { status: 403 }
      );
    }

    studentId = requestedStudentId;
    if (ctx.profile.role === 'lecturer') {
      advisorId = ctx.userId;
      initialStatus = 'confirmed';
    } else {
      advisorId =
        (await resolveAdvisorIdForStudent(ctx, studentId)) ?? ctx.userId;
      initialStatus = 'confirmed';
    }
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: inserted, error: insertErr } = await writer
    .from('advising_meetings')
    .insert({
      student_id: studentId,
      advisor_id: advisorId,
      requested_by: ctx.userId,
      title,
      agenda,
      meeting_mode: meetingMode,
      location_or_link: locationOrLink,
      scheduled_for: scheduledDate.toISOString(),
      duration_minutes: duration,
      status: initialStatus,
    })
    .select('id')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to schedule advising meeting.' },
      { status: 500 }
    );
  }

  const recipientId = ctx.profile.role === 'student' ? advisorId : studentId;
  const formattedTime = scheduledDate.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  await writer.from('notifications').insert({
    user_id: recipientId,
    kind: 'meeting',
    title:
      ctx.profile.role === 'student'
        ? 'New advising meeting request'
        : 'Advising meeting scheduled',
    body: `${ctx.profile.full_name} scheduled "${title}" for ${formattedTime}.`,
    href: '/dashboard#meetings',
    metadata: { meeting_id: inserted.id },
  });

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json({ meetings }, { status: 201 });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let body: {
    meetingId?: string;
    status?: MeetingStatus;
    scheduledFor?: string;
    locationOrLink?: string;
    responseNote?: string;
  };

  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const meetingId = (body.meetingId || '').trim();
  if (!meetingId) {
    return NextResponse.json({ error: 'Meeting ID is required.' }, { status: 400 });
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: existing, error: fetchErr } = await writer
    .from('advising_meetings')
    .select('*')
    .eq('id', meetingId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: 'Meeting not found.' }, { status: 404 });
  }

  const isParticipant =
    existing.student_id === ctx.userId || existing.advisor_id === ctx.userId;
  if (!isParticipant && ctx.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only meeting participants may update this appointment.' },
      { status: 403 }
    );
  }

  const allowedStatuses: MeetingStatus[] = [
    'requested',
    'confirmed',
    'rescheduled',
    'completed',
    'cancelled',
  ];
  const nextStatus: MeetingStatus =
    body.status && allowedStatuses.includes(body.status)
      ? body.status
      : existing.status;

  if (
    ctx.profile.role === 'student' &&
    nextStatus === 'confirmed' &&
    existing.requested_by === ctx.userId
  ) {
    return NextResponse.json(
      { error: 'Your advisor must confirm a student-requested meeting.' },
      { status: 403 }
    );
  }

  if (ctx.profile.role === 'student' && nextStatus === 'completed') {
    return NextResponse.json(
      { error: 'Only your advisor may mark a session as completed.' },
      { status: 403 }
    );
  }

  let nextScheduledFor = existing.scheduled_for;
  if (body.scheduledFor) {
    const parsed = new Date(body.scheduledFor);
    if (Number.isNaN(parsed.getTime())) {
      return NextResponse.json(
        { error: 'Invalid reschedule date and time.' },
        { status: 400 }
      );
    }
    nextScheduledFor = parsed.toISOString();
  }

  const nextLocation =
    typeof body.locationOrLink === 'string'
      ? body.locationOrLink.trim().slice(0, 240) || null
      : existing.location_or_link;
  const nextNote =
    typeof body.responseNote === 'string'
      ? body.responseNote.trim().slice(0, 500) || null
      : existing.response_note;

  const { error: updateErr } = await writer
    .from('advising_meetings')
    .update({
      status: nextStatus,
      scheduled_for: nextScheduledFor,
      location_or_link: nextLocation,
      response_note: nextNote,
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id);

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || 'Unable to update meeting.' },
      { status: 500 }
    );
  }

  const recipientId =
    existing.student_id === ctx.userId
      ? existing.advisor_id
      : existing.student_id;

  const statusLabel =
    nextStatus === 'confirmed'
      ? 'confirmed'
      : nextStatus === 'rescheduled'
        ? 'rescheduled'
        : nextStatus === 'completed'
          ? 'marked completed'
          : nextStatus === 'cancelled'
            ? 'cancelled'
            : 'updated';

  await writer.from('notifications').insert({
    user_id: recipientId,
    kind: 'meeting',
    title: `Advising meeting ${statusLabel}`,
    body: `${ctx.profile.full_name} ${statusLabel} "${existing.title}".`,
    href: '/dashboard#meetings',
    metadata: { meeting_id: existing.id, status: nextStatus },
  });

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json({ meetings });
}
