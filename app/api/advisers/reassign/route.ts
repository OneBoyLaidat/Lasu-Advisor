import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getHodCohortManagementData,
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
  if (ctx.profile.role !== 'hod') {
    return NextResponse.json(
      { error: 'Only a Head of Department may manage level cohort advisor assignments.' },
      { status: 403 }
    );
  }
  if (!ctx.departmentId) {
    return NextResponse.json(
      { error: 'Head of Department account must belong to a department.' },
      { status: 400 }
    );
  }

  const data = await getHodCohortManagementData(ctx);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'hod') {
    return NextResponse.json(
      { error: 'Only a Head of Department may assign or reassign cohort level advisors.' },
      { status: 403 }
    );
  }
  if (!ctx.departmentId) {
    return NextResponse.json(
      { error: 'Your HOD account is not linked to an academic department.' },
      { status: 400 }
    );
  }

  let body: {
    level?: number | string;
    newAdvisorStaffId?: string;
    reason?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const levelNum = Number.parseInt(String(body.level ?? '').replace(/\D+/g, ''), 10);
  if (![100, 200, 300, 400, 500, 600].includes(levelNum)) {
    return NextResponse.json(
      { error: 'Select a valid cohort level (100 – 600 Level).' },
      { status: 400 }
    );
  }

  const newAdvisorStaffId = (body.newAdvisorStaffId || '').trim().toUpperCase();
  if (!newAdvisorStaffId) {
    return NextResponse.json(
      { error: 'Select a departmental lecturer to assign to this cohort.' },
      { status: 400 }
    );
  }

  const reason =
    (body.reason || '').trim() ||
    `${levelNum} Level cohort advisor assigned by Head of Department`;

  const writer = ctx.service ?? ctx.supabase;

  const { data: newAdvisor } = await writer
    .from('profiles')
    .select('id, full_name, staff_id, department_id, role')
    .eq('staff_id', newAdvisorStaffId)
    .in('role', ['lecturer', 'hod'])
    .maybeSingle();

  if (!newAdvisor) {
    return NextResponse.json(
      { error: 'The selected departmental advisor was not found.' },
      { status: 404 }
    );
  }

  if (newAdvisor.department_id !== ctx.departmentId) {
    return NextResponse.json(
      { error: 'HOD can only assign lecturers within their own department.' },
      { status: 403 }
    );
  }

  const now = new Date().toISOString();

  // 1. Collect EVERY student in this department at target level
  const { data: deptStudents } = await writer
    .from('profiles')
    .select('id, full_name')
    .eq('role', 'student')
    .eq('department_id', ctx.departmentId);

  const deptStudentIds = (deptStudents ?? []).map((s) => s.id);
  const { data: cohortStudentsRaw } =
    deptStudentIds.length > 0
      ? await writer
          .from('student_profiles')
          .select('user_id, admission_session')
          .in('user_id', deptStudentIds)
          .eq('level', levelNum)
      : { data: [] };

  const studentNameMap = new Map(
    (deptStudents ?? []).map((s) => [s.id, s.full_name])
  );
  const cohortStudentIds = (cohortStudentsRaw ?? []).map((s) => s.user_id);
  const firstSession =
    (cohortStudentsRaw ?? [])
      .map((s) => s.admission_session)
      .filter(Boolean)
      .sort()[0] || 'ALL';

  // 2. End active assignments for (department_id, level) and record the new active cohort assignment
  await writer
    .from('adviser_assignments')
    .update({ ends_at: now })
    .eq('department_id', ctx.departmentId)
    .eq('level', levelNum)
    .is('ends_at', null);

  const { error: assignErr } = await writer.from('adviser_assignments').insert({
    lecturer_id: newAdvisor.id,
    department_id: ctx.departmentId,
    programme: ctx.profile.department || 'Department Cohort',
    admission_session: firstSession,
    level: levelNum,
  });

  if (assignErr) {
    return NextResponse.json(
      { error: assignErr.message || 'Could not record cohort advisor assignment.' },
      { status: 500 }
    );
  }

  // 3. Bulk-assign every student in the level cohort, archive old active chats, open new active chats
  if (cohortStudentIds.length > 0) {
    await writer
      .from('chats')
      .update({
        status: 'archived',
        archived_at: now,
        archived_reason: reason,
        updated_at: now,
      })
      .in('student_id', cohortStudentIds)
      .eq('chat_kind', 'student_advisor')
      .eq('status', 'active')
      .neq('advisor_id', newAdvisor.id);

    const { data: existingActiveChats } = await writer
      .from('chats')
      .select('student_id')
      .in('student_id', cohortStudentIds)
      .eq('advisor_id', newAdvisor.id)
      .eq('chat_kind', 'student_advisor')
      .eq('status', 'active');

    const alreadyHasChat = new Set(
      (existingActiveChats ?? []).map((c) => c.student_id)
    );
    const missingChatRows = cohortStudentIds
      .filter((sid) => !alreadyHasChat.has(sid))
      .map((sid) => ({
        student_id: sid,
        advisor_id: newAdvisor.id,
        chat_kind: 'student_advisor' as const,
        status: 'active' as const,
      }));

    if (missingChatRows.length > 0) {
      await writer.from('chats').insert(missingChatRows);
    }

    await writer
      .from('student_profiles')
      .update({ assigned_advisor_id: newAdvisor.id })
      .in('user_id', cohortStudentIds);

    await writer
      .from('profiles')
      .update({ updated_at: now })
      .in('id', [...cohortStudentIds, newAdvisor.id]);

    const studentNotifications = cohortStudentIds.map((sid) => ({
      user_id: sid,
      kind: 'advisor_reassigned' as const,
      title: 'Level advisor updated',
      body: `${newAdvisor.full_name} is now assigned as your ${levelNum} Level advisor. Previous conversations with a former advisor are archived in read-only mode.`,
      href: '/dashboard/messages',
      metadata: {
        advisor_id: newAdvisor.id,
        level: levelNum,
        reason,
        student_name: studentNameMap.get(sid) ?? null,
      },
    }));

    await writer.from('notifications').insert(studentNotifications);
  } else {
    await writer
      .from('profiles')
      .update({ updated_at: now })
      .eq('id', newAdvisor.id);
  }

  await writer.from('notifications').insert({
    user_id: newAdvisor.id,
    kind: 'advisor_reassigned',
    title: `${levelNum} Level cohort assigned`,
    body: `You have been assigned to ${levelNum} Level (${cohortStudentIds.length} student(s)) in ${
      ctx.profile.department || 'your department'
    }.`,
    href: '/dashboard/messages',
    metadata: { level: levelNum, student_count: cohortStudentIds.length, reason },
  });

  await writer.from('audit_events').insert({
    actor_id: ctx.userId,
    action: 'cohort_advisor_assigned',
    entity_type: 'adviser_assignment',
    entity_id: String(levelNum),
    metadata: {
      new_advisor_id: newAdvisor.id,
      department_id: ctx.departmentId,
      level: levelNum,
      reassigned_count: cohortStudentIds.length,
      reason,
    },
  });

  const cohortData = await getHodCohortManagementData(ctx);
  return NextResponse.json({
    ok: true,
    level: levelNum,
    reassignedCount: cohortStudentIds.length,
    newAdvisorName: newAdvisor.full_name,
    ...cohortData,
  });
}
