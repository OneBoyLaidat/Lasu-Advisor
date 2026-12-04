import { NextResponse } from 'next/server';
import { getAuthenticatedPortalContext } from '@/lib/portal/server';
import { normalizeMatric } from '@/lib/identity';

export const dynamic = 'force-dynamic';

type ReassignStudentRow = {
  matric_no: string;
  full_name: string;
  programme: string;
  level: number;
  admission_session: string;
  current_advisor_name: string | null;
  current_advisor_staff_id: string | null;
};

type AdvisorOption = {
  staff_id: string;
  full_name: string;
  role: string;
  email: string | null;
  department: string | null;
  assigned_students: number;
};

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'hod' && ctx.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only a Head of Department or Administrator may manage advisor assignments.' },
      { status: 403 }
    );
  }

  let studentProfilesQuery = ctx.reader
    .from('profiles')
    .select('id, full_name, department_id')
    .eq('role', 'student');

  let advisorProfilesQuery = ctx.reader
    .from('profiles')
    .select('id, full_name, staff_id, email, role, department_id')
    .in('role', ['lecturer', 'hod']);

  if (ctx.profile.role === 'hod' && ctx.departmentId) {
    studentProfilesQuery = studentProfilesQuery.eq('department_id', ctx.departmentId);
    advisorProfilesQuery = advisorProfilesQuery.eq('department_id', ctx.departmentId);
  }

  const [studentsRes, advisorsRes, deptsRes, activeAssignmentsRes] = await Promise.all([
    studentProfilesQuery,
    advisorProfilesQuery,
    ctx.reader.from('departments').select('id, name'),
    ctx.reader
      .from('adviser_assignments')
      .select('lecturer_id, department_id, programme, admission_session, level')
      .is('ends_at', null),
  ]);

  const studentIds = (studentsRes.data ?? []).map((s) => s.id);
  const { data: studentAcademicRows } =
    studentIds.length > 0
      ? await ctx.reader
          .from('student_profiles')
          .select('user_id, matric_no, programme, level, admission_session, assigned_advisor_id')
          .in('user_id', studentIds)
      : { data: [] };

  const deptNameMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d.name]));
  const studentNameMap = new Map((studentsRes.data ?? []).map((s) => [s.id, s]));
  const advisorMap = new Map((advisorsRes.data ?? []).map((a) => [a.id, a]));
  const advisorCountMap = new Map<string, number>();

  const students: ReassignStudentRow[] = (studentAcademicRows ?? [])
    .map((sp) => {
      const p = studentNameMap.get(sp.user_id);
      if (!p) return null;

      let advisorId = sp.assigned_advisor_id ?? null;
      if (!advisorId && p.department_id) {
        const match = (activeAssignmentsRes.data ?? []).find(
          (a) =>
            a.department_id === p.department_id &&
            a.programme === sp.programme &&
            a.admission_session === sp.admission_session &&
            a.level === sp.level
        );
        advisorId = match?.lecturer_id ?? null;
      }

      if (advisorId) {
        advisorCountMap.set(advisorId, (advisorCountMap.get(advisorId) ?? 0) + 1);
      }
      const adv = advisorId ? advisorMap.get(advisorId) : undefined;

      return {
        matric_no: sp.matric_no,
        full_name: p.full_name,
        programme: sp.programme,
        level: sp.level,
        admission_session: sp.admission_session,
        current_advisor_name: adv?.full_name ?? null,
        current_advisor_staff_id: adv?.staff_id ?? null,
      } satisfies ReassignStudentRow;
    })
    .filter((row): row is ReassignStudentRow => row !== null)
    .sort((a, b) => a.matric_no.localeCompare(b.matric_no));

  const advisors: AdvisorOption[] = (advisorsRes.data ?? [])
    .filter((a) => Boolean(a.staff_id))
    .map((a) => ({
      staff_id: a.staff_id as string,
      full_name: a.full_name,
      role: a.role,
      email: a.email,
      department: a.department_id ? deptNameMap.get(a.department_id) ?? null : null,
      assigned_students: advisorCountMap.get(a.id) ?? 0,
    }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return NextResponse.json({ students, advisors });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'hod' && ctx.profile.role !== 'admin') {
    return NextResponse.json(
      { error: 'Only a Head of Department or Administrator may reassign level advisors.' },
      { status: 403 }
    );
  }

  let body: {
    mode?: 'student' | 'advisor_departure';
    matricNo?: string;
    fromAdvisorStaffId?: string;
    newAdvisorStaffId?: string;
    reason?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const mode = body.mode === 'advisor_departure' ? 'advisor_departure' : 'student';
  const newAdvisorStaffId = (body.newAdvisorStaffId || '').trim().toUpperCase();
  const reason =
    (body.reason || '').trim() ||
    (mode === 'advisor_departure'
      ? 'Former level advisor departed; reassigned by Head of Department'
      : 'Level advisor reassigned by Head of Department');

  if (!newAdvisorStaffId) {
    return NextResponse.json(
      { error: 'Select the new level advisor.' },
      { status: 400 }
    );
  }

  const writer = ctx.service ?? ctx.supabase;

  const { data: newAdvisor } = await writer
    .from('profiles')
    .select('id, full_name, staff_id, department_id, role')
    .eq('staff_id', newAdvisorStaffId)
    .in('role', ['lecturer', 'hod'])
    .maybeSingle();

  if (!newAdvisor) {
    return NextResponse.json(
      { error: 'The selected replacement advisor was not found.' },
      { status: 404 }
    );
  }

  if (
    ctx.profile.role === 'hod' &&
    ctx.departmentId &&
    newAdvisor.department_id !== ctx.departmentId
  ) {
    return NextResponse.json(
      { error: 'HOD can only assign advisors within their department.' },
      { status: 403 }
    );
  }

  const targetStudents: Array<{ id: string; full_name: string; department_id: string | null }> = [];

  if (mode === 'student') {
    const cleanMatric = normalizeMatric(body.matricNo || '');
    if (!cleanMatric) {
      return NextResponse.json(
        { error: 'Select a student to reassign.' },
        { status: 400 }
      );
    }

    const { data: sp } = await writer
      .from('student_profiles')
      .select('user_id')
      .eq('matric_no', cleanMatric)
      .maybeSingle();

    if (!sp) {
      return NextResponse.json({ error: 'Student record not found.' }, { status: 404 });
    }

    const { data: studentProfile } = await writer
      .from('profiles')
      .select('id, full_name, department_id')
      .eq('id', sp.user_id)
      .eq('role', 'student')
      .maybeSingle();

    if (!studentProfile) {
      return NextResponse.json({ error: 'Student profile not found.' }, { status: 404 });
    }

    if (
      ctx.profile.role === 'hod' &&
      ctx.departmentId &&
      studentProfile.department_id !== ctx.departmentId
    ) {
      return NextResponse.json(
        { error: 'HOD can only reassign students within their department.' },
        { status: 403 }
      );
    }

    targetStudents.push(studentProfile);
  } else {
    const fromStaffId = (body.fromAdvisorStaffId || '').trim().toUpperCase();
    if (!fromStaffId || fromStaffId === newAdvisorStaffId) {
      return NextResponse.json(
        { error: 'Select a departing advisor distinct from the replacement advisor.' },
        { status: 400 }
      );
    }

    const { data: oldAdvisor } = await writer
      .from('profiles')
      .select('id, department_id')
      .eq('staff_id', fromStaffId)
      .maybeSingle();

    if (!oldAdvisor) {
      return NextResponse.json(
        { error: 'Departing advisor record not found.' },
        { status: 404 }
      );
    }

    // End active cohort assignments for the departing advisor and transfer to new advisor
    const { data: oldCohorts } = await writer
      .from('adviser_assignments')
      .select('id, department_id, programme, admission_session, level')
      .eq('lecturer_id', oldAdvisor.id)
      .is('ends_at', null);

    const nowIso = new Date().toISOString();
    for (const c of oldCohorts ?? []) {
      await writer
        .from('adviser_assignments')
        .update({ ends_at: nowIso })
        .eq('id', c.id);

      await writer.from('adviser_assignments').insert({
        lecturer_id: newAdvisor.id,
        department_id: c.department_id,
        programme: c.programme,
        admission_session: c.admission_session,
        level: c.level,
      });
    }

    const { data: assignedStudents } = await writer
      .from('student_profiles')
      .select('user_id')
      .eq('assigned_advisor_id', oldAdvisor.id);

    const ids = new Set((assignedStudents ?? []).map((s) => s.user_id));
    for (const c of oldCohorts ?? []) {
      const { data: cohortStudents } = await writer
        .from('student_profiles')
        .select('user_id, assigned_advisor_id')
        .eq('programme', c.programme)
        .eq('admission_session', c.admission_session)
        .eq('level', c.level);
      for (const cs of cohortStudents ?? []) {
        if (!cs.assigned_advisor_id || cs.assigned_advisor_id === oldAdvisor.id) {
          ids.add(cs.user_id);
        }
      }
    }

    if (ids.size > 0) {
      const { data: stProfiles } = await writer
        .from('profiles')
        .select('id, full_name, department_id')
        .in('id', Array.from(ids))
        .eq('role', 'student');
      for (const st of stProfiles ?? []) {
        if (
          ctx.profile.role !== 'hod' ||
          !ctx.departmentId ||
          st.department_id === ctx.departmentId
        ) {
          targetStudents.push(st);
        }
      }
    }
  }

  if (targetStudents.length === 0) {
    return NextResponse.json(
      { error: 'No students matched for advisor reassignment.' },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const createdChats: string[] = [];

  for (const student of targetStudents) {
    // 1. Archive existing active student-advisor chat(s)
    await writer
      .from('chats')
      .update({
        status: 'archived',
        archived_at: now,
        archived_reason: reason,
        updated_at: now,
      })
      .eq('student_id', student.id)
      .eq('chat_kind', 'student_advisor')
      .eq('status', 'active');

    // 2. Automatically create a new active chat with the new advisor
    const { data: newChat, error: chatErr } = await writer
      .from('chats')
      .insert({
        student_id: student.id,
        advisor_id: newAdvisor.id,
        chat_kind: 'student_advisor',
        status: 'active',
      })
      .select('id')
      .single();

    if (chatErr || !newChat) {
      return NextResponse.json(
        { error: chatErr?.message || 'Unable to open chat with new advisor.' },
        { status: 500 }
      );
    }
    createdChats.push(newChat.id);

    // 3. Update student profile and advisor profile timestamps to reflect change
    await writer
      .from('student_profiles')
      .update({ assigned_advisor_id: newAdvisor.id })
      .eq('user_id', student.id);

    await writer
      .from('profiles')
      .update({ updated_at: now })
      .in('id', [student.id, newAdvisor.id]);

    // 4. Send in-app notifications to BOTH the student and the new advisor
    await writer.from('notifications').insert([
      {
        user_id: student.id,
        kind: 'advisor_reassigned',
        title: 'Level advisor updated',
        body: `${newAdvisor.full_name} is now your assigned level advisor. Your previous conversation has been moved to Archived (read-only).`,
        href: '/dashboard/messages',
        metadata: { chat_id: newChat.id, reason },
      },
      {
        user_id: newAdvisor.id,
        kind: 'advisor_reassigned',
        title: 'New advisee assigned',
        body: `${student.full_name} has been assigned to you for academic advising. Your new chat thread is ready.`,
        href: '/dashboard/messages',
        metadata: { chat_id: newChat.id, reason },
      },
    ]);

    await writer.from('audit_events').insert({
      actor_id: ctx.userId,
      action: 'advisor_reassigned',
      entity_type: 'student_profile',
      entity_id: student.id,
      metadata: {
        new_advisor_id: newAdvisor.id,
        chat_id: newChat.id,
        reason,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    reassignedCount: targetStudents.length,
    newAdvisorName: newAdvisor.full_name,
    chatIds: createdChats,
  });
}
