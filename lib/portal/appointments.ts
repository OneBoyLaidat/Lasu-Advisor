import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  type AuthenticatedPortalContext,
  getAdvisingMeetings,
  getScopedStudentIds,
  resolveAdvisorIdForStudent,
} from '@/lib/portal/server';
import type { MeetingMode, MeetingStatus } from '@/lib/types';

export type CreateAppointmentBody = {
  targetType?: 'individual' | 'department';
  studentId?: string;
  departmentId?: string;
  targetLevel?: number | string | null;
  title?: string;
  agenda?: string;
  meetingMode?: MeetingMode;
  locationOrLink?: string;
  scheduledFor?: string;
  durationMinutes?: number;
};

export type UpdateAppointmentBody = {
  meetingId?: string;
  status?: MeetingStatus;
  scheduledFor?: string;
  locationOrLink?: string;
  responseNote?: string;
};

const STAFF_SCHEDULER_ROLES = new Set(['lecturer', 'hod', 'dean']);

export async function handleCreateAppointment(
  ctx: AuthenticatedPortalContext,
  body: CreateAppointmentBody
) {
  if (ctx.profile.role === 'student') {
    return NextResponse.json(
      {
        error:
          'Students cannot schedule appointments directly. Please message your assigned Level Advisor to request a session.',
      },
      { status: 403 }
    );
  }

  if (!STAFF_SCHEDULER_ROLES.has(ctx.profile.role)) {
    return NextResponse.json(
      { error: 'Only Lecturers, Level Advisors, HODs, and Deans can schedule appointments.' },
      { status: 403 }
    );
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
      { error: 'Please select a valid date and time for the appointment.' },
      { status: 400 }
    );
  }

  const duration = Number.isFinite(body.durationMinutes)
    ? Math.max(15, Math.min(180, Number(body.durationMinutes)))
    : 30;
  const agenda = (body.agenda || '').trim().slice(0, 1000) || null;
  const locationOrLink = (body.locationOrLink || '').trim().slice(0, 240) || null;
  const targetType = body.targetType === 'department' ? 'department' : 'individual';

  const writer = ctx.service ?? ctx.supabase;
  const formattedTime = scheduledDate.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (targetType === 'individual') {
    const requestedStudentId = (body.studentId || '').trim();
    if (!requestedStudentId) {
      return NextResponse.json(
        { error: 'Select a student to schedule an individual appointment with.' },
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

    const [{ data: stProfile }, { data: stAcademic }] = await Promise.all([
      writer
        .from('profiles')
        .select('department_id')
        .eq('id', requestedStudentId)
        .maybeSingle(),
      writer
        .from('student_profiles')
        .select('level')
        .eq('user_id', requestedStudentId)
        .maybeSingle(),
    ]);

    const advisorId =
      ctx.profile.role === 'lecturer'
        ? ctx.userId
        : (await resolveAdvisorIdForStudent(ctx, requestedStudentId)) ?? ctx.userId;

    // Idempotency guard against duplicate submissions / double-clicks
    const scheduledIso = scheduledDate.toISOString();
    const { data: existingDup } = await writer
      .from('advising_meetings')
      .select('id')
      .eq('student_id', requestedStudentId)
      .eq('requested_by', ctx.userId)
      .eq('title', title)
      .eq('scheduled_for', scheduledIso)
      .in('status', ['confirmed', 'requested', 'rescheduled'])
      .limit(1)
      .maybeSingle();

    if (existingDup?.id) {
      const meetings = await getAdvisingMeetings(ctx);
      return NextResponse.json(
        { ok: true, idempotent: true, scheduledCount: 0, meetings },
        { status: 200 }
      );
    }

    const fullRow = {
      student_id: requestedStudentId,
      advisor_id: advisorId,
      requested_by: ctx.userId,
      title,
      agenda,
      meeting_mode: meetingMode,
      location_or_link: locationOrLink,
      scheduled_for: scheduledIso,
      duration_minutes: duration,
      status: 'confirmed' as const,
      target_type: 'individual' as const,
      department_id: stProfile?.department_id ?? ctx.departmentId ?? null,
      target_level: stAcademic?.level ?? null,
    };

    let insertedId: string | null = null;
    const { data: inserted, error: insertErr } = await writer
      .from('advising_meetings')
      .insert(fullRow)
      .select('id')
      .single();

    if (insertErr && /target_type|target_level|department_id|batch_id/i.test(insertErr.message)) {
      const { data: fallback, error: fbErr } = await writer
        .from('advising_meetings')
        .insert({
          student_id: requestedStudentId,
          advisor_id: advisorId,
          requested_by: ctx.userId,
          title,
          agenda,
          meeting_mode: meetingMode,
          location_or_link: locationOrLink,
          scheduled_for: scheduledIso,
          duration_minutes: duration,
          status: 'confirmed',
        })
        .select('id')
        .single();
      if (fbErr || !fallback) {
        return NextResponse.json(
          { error: fbErr?.message || 'Unable to schedule appointment.' },
          { status: 500 }
        );
      }
      insertedId = fallback.id;
    } else if (insertErr || !inserted) {
      return NextResponse.json(
        { error: insertErr?.message || 'Unable to schedule appointment.' },
        { status: 500 }
      );
    } else {
      insertedId = inserted.id;
    }

    await writer.from('notifications').insert({
      user_id: requestedStudentId,
      kind: 'meeting',
      title: 'Advising appointment scheduled',
      body: `${ctx.profile.full_name} scheduled "${title}" for ${formattedTime}.`,
      href: '/dashboard#meetings',
      metadata: { meeting_id: insertedId, target_type: 'individual' },
    });

    const meetings = await getAdvisingMeetings(ctx);
    return NextResponse.json(
      { ok: true, scheduledCount: 1, meetings },
      { status: 201 }
    );
  }

  // Bulk / Department & Cohort Appointment Broadcast
  const requestedDeptId =
    (body.departmentId || '').trim() ||
    (ctx.profile.role === 'hod' || ctx.profile.role === 'lecturer'
      ? ctx.departmentId || ''
      : '');

  if (!requestedDeptId) {
    return NextResponse.json(
      { error: 'Select a target department for this bulk appointment.' },
      { status: 400 }
    );
  }

  const { data: targetDept } = await writer
    .from('departments')
    .select('id, name, faculty_id')
    .eq('id', requestedDeptId)
    .maybeSingle();

  if (!targetDept) {
    return NextResponse.json(
      { error: 'Target department was not found.' },
      { status: 404 }
    );
  }

  if (
    (ctx.profile.role === 'lecturer' || ctx.profile.role === 'hod') &&
    targetDept.id !== ctx.departmentId
  ) {
    return NextResponse.json(
      { error: 'You can only schedule bulk appointments for your own department.' },
      { status: 403 }
    );
  }

  if (ctx.profile.role === 'dean' && targetDept.faculty_id !== ctx.facultyId) {
    return NextResponse.json(
      { error: 'Deans can only schedule bulk appointments within their assigned faculty.' },
      { status: 403 }
    );
  }

  const rawLevelStr = String(body.targetLevel ?? '').trim().toLowerCase();
  let targetLevel: number | null = null;
  if (rawLevelStr && rawLevelStr !== 'all') {
    const parsedLevel = Number.parseInt(rawLevelStr.replace(/\D+/g, ''), 10);
    if (![100, 200, 300, 400].includes(parsedLevel)) {
      return NextResponse.json(
        { error: 'Select a valid class level (100L–400L) or All levels.' },
        { status: 400 }
      );
    }
    targetLevel = parsedLevel;
  }

  const { data: deptStudents } = await writer
    .from('profiles')
    .select('id')
    .eq('role', 'student')
    .eq('department_id', targetDept.id);

  let targetStudentIds = (deptStudents ?? []).map((s) => s.id);

  if (targetLevel !== null && targetStudentIds.length > 0) {
    const { data: matchedLevels } = await writer
      .from('student_profiles')
      .select('user_id')
      .in('user_id', targetStudentIds)
      .eq('level', targetLevel);
    targetStudentIds = (matchedLevels ?? []).map((r) => r.user_id);
  }

  if (targetStudentIds.length === 0) {
    return NextResponse.json(
      {
        error: `No enrolled students found in ${targetDept.name}${
          targetLevel ? ` (${targetLevel} Level)` : ''
        } yet.`,
      },
      { status: 409 }
    );
  }

  const scheduledIso = scheduledDate.toISOString();
  const { data: existingBulkDup } = await writer
    .from('advising_meetings')
    .select('id, batch_id')
    .eq('requested_by', ctx.userId)
    .eq('department_id', targetDept.id)
    .eq('title', title)
    .eq('scheduled_for', scheduledIso)
    .in('status', ['confirmed', 'requested', 'rescheduled'])
    .limit(1)
    .maybeSingle();

  if (existingBulkDup?.id) {
    const meetings = await getAdvisingMeetings(ctx);
    return NextResponse.json(
      {
        ok: true,
        idempotent: true,
        batchId: existingBulkDup.batch_id,
        scheduledCount: 0,
        scopeLabel: `${targetDept.name}${targetLevel ? ` (${targetLevel}L)` : ''}`,
        meetings,
      },
      { status: 200 }
    );
  }

  const batchId = randomUUID();
  const rowsToInsert = targetStudentIds.map((sid) => ({
    student_id: sid,
    advisor_id: ctx.userId,
    requested_by: ctx.userId,
    title,
    agenda,
    meeting_mode: meetingMode,
    location_or_link: locationOrLink,
    scheduled_for: scheduledDate.toISOString(),
    duration_minutes: duration,
    status: 'confirmed' as const,
    target_type: 'department' as const,
    department_id: targetDept.id,
    target_level: targetLevel,
    batch_id: batchId,
  }));

  const { error: bulkErr } = await writer
    .from('advising_meetings')
    .insert(rowsToInsert);

  if (bulkErr && /target_type|target_level|department_id|batch_id/i.test(bulkErr.message)) {
    const fallbackRows = targetStudentIds.map((sid) => ({
      student_id: sid,
      advisor_id: ctx.userId,
      requested_by: ctx.userId,
      title,
      agenda,
      meeting_mode: meetingMode,
      location_or_link: locationOrLink,
      scheduled_for: scheduledDate.toISOString(),
      duration_minutes: duration,
      status: 'confirmed' as const,
    }));
    const { error: fbErr } = await writer
      .from('advising_meetings')
      .insert(fallbackRows);
    if (fbErr) {
      return NextResponse.json(
        { error: fbErr.message || 'Unable to schedule bulk appointments.' },
        { status: 500 }
      );
    }
  } else if (bulkErr) {
    return NextResponse.json(
      { error: bulkErr.message || 'Unable to schedule bulk appointments.' },
      { status: 500 }
    );
  }

  const scopeLabel = `${targetDept.name}${targetLevel ? ` (${targetLevel}L)` : ''}`;
  await writer.from('notifications').insert(
    targetStudentIds.map((sid) => ({
      user_id: sid,
      kind: 'meeting' as const,
      title: `Department appointment: ${scopeLabel}`,
      body: `${ctx.profile.full_name} scheduled "${title}" for ${scopeLabel} on ${formattedTime}.`,
      href: '/dashboard#meetings',
      metadata: {
        batch_id: batchId,
        target_type: 'department',
        department_id: targetDept.id,
        target_level: targetLevel,
      },
    }))
  );

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json(
    {
      ok: true,
      batchId,
      scheduledCount: targetStudentIds.length,
      scopeLabel,
      meetings,
    },
    { status: 201 }
  );
}

export async function handleUpdateAppointment(
  ctx: AuthenticatedPortalContext,
  body: UpdateAppointmentBody
) {
  if (ctx.profile.role === 'student' || !STAFF_SCHEDULER_ROLES.has(ctx.profile.role)) {
    return NextResponse.json(
      { error: 'Only academic staff may modify scheduled appointments.' },
      { status: 403 }
    );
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
    return NextResponse.json({ error: 'Appointment not found.' }, { status: 404 });
  }

  const scopedIds = await getScopedStudentIds(ctx);
  const hasScope =
    existing.advisor_id === ctx.userId ||
    existing.requested_by === ctx.userId ||
    scopedIds.includes(existing.student_id);

  if (!hasScope) {
    return NextResponse.json(
      { error: 'Appointment is outside your advising scope.' },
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

  if (
    existing.status === nextStatus &&
    new Date(existing.scheduled_for).getTime() === new Date(nextScheduledFor).getTime() &&
    existing.location_or_link === nextLocation &&
    existing.response_note === nextNote
  ) {
    const meetings = await getAdvisingMeetings(ctx);
    return NextResponse.json({ ok: true, idempotent: true, meetings });
  }

  const updatePayload = {
    status: nextStatus,
    scheduled_for: nextScheduledFor,
    location_or_link: nextLocation,
    response_note: nextNote,
    updated_at: new Date().toISOString(),
  };

  let affectedStudentIds = [existing.student_id];
  if (existing.batch_id) {
    const { data: batchRows } = await writer
      .from('advising_meetings')
      .select('student_id')
      .eq('batch_id', existing.batch_id);
    if (batchRows && batchRows.length > 0) {
      affectedStudentIds = Array.from(new Set(batchRows.map((r) => r.student_id)));
    }
    const { error: batchErr } = await writer
      .from('advising_meetings')
      .update(updatePayload)
      .eq('batch_id', existing.batch_id);
    if (batchErr) {
      return NextResponse.json(
        { error: batchErr.message || 'Unable to update batch appointment.' },
        { status: 500 }
      );
    }
  } else {
    const { error: updateErr } = await writer
      .from('advising_meetings')
      .update(updatePayload)
      .eq('id', existing.id);
    if (updateErr) {
      return NextResponse.json(
        { error: updateErr.message || 'Unable to update appointment.' },
        { status: 500 }
      );
    }
  }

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

  await writer.from('notifications').insert(
    affectedStudentIds.map((sid) => ({
      user_id: sid,
      kind: 'meeting' as const,
      title: `Advising appointment ${statusLabel}`,
      body: `${ctx.profile.full_name} ${statusLabel} "${existing.title}".`,
      href: '/dashboard#meetings',
      metadata: {
        meeting_id: existing.id,
        batch_id: existing.batch_id ?? null,
        status: nextStatus,
      },
    }))
  );

  const meetings = await getAdvisingMeetings(ctx);
  return NextResponse.json({ meetings });
}
