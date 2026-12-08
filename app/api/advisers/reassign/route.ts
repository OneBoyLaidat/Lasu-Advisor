import { NextResponse } from 'next/server';
import { COHORT_LEVELS } from '@/lib/academic';
import {
  getAuthenticatedPortalContext,
  getHodCohortManagementData,
} from '@/lib/portal/server';
import { validateCohortAssignment } from '@/lib/scope';

export const dynamic = 'force-dynamic';

const VALID_LEVELS = new Set<number>(COHORT_LEVELS);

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

async function performUnassign(
  ctx: Extract<Awaited<ReturnType<typeof getAuthenticatedPortalContext>>, { authenticated: true; incomplete: false }>,
  levelNum: number,
  reason: string
) {
  const writer = ctx.service ?? ctx.supabase;
  const now = new Date().toISOString();

  const { data: activeAssignments } = await writer
    .from('adviser_assignments')
    .select('id, lecturer_id')
    .eq('department_id', ctx.departmentId as string)
    .eq('level', levelNum)
    .is('ends_at', null);

  if (!activeAssignments || activeAssignments.length === 0) {
    const cohortData = await getHodCohortManagementData(ctx);
    return NextResponse.json({
      ok: true,
      alreadyUnassigned: true,
      level: levelNum,
      previousAdvisorName: null,
      unassignedCount: 0,
      ...cohortData,
    });
  }

  const prevAdvisorIds = Array.from(new Set(activeAssignments.map((a) => a.lecturer_id)));
  const { data: prevAdvisorProfiles } = await writer
    .from('profiles')
    .select('id, full_name')
    .in('id', prevAdvisorIds);
  const previousAdvisorName =
    prevAdvisorProfiles?.map((p) => p.full_name).filter(Boolean).join(', ') || null;

  await writer
    .from('adviser_assignments')
    .update({ ends_at: now })
    .eq('department_id', ctx.departmentId as string)
    .eq('level', levelNum)
    .is('ends_at', null);

  const { data: deptStudents } = await writer
    .from('profiles')
    .select('id')
    .eq('role', 'student')
    .eq('department_id', ctx.departmentId as string);

  const deptStudentIds = (deptStudents ?? []).map((s) => s.id);
  const { data: cohortStudentsRaw } =
    deptStudentIds.length > 0
      ? await writer
          .from('student_profiles')
          .select('user_id')
          .in('user_id', deptStudentIds)
          .eq('level', levelNum)
      : { data: [] };

  const cohortStudentIds = (cohortStudentsRaw ?? []).map((s) => s.user_id);

  if (cohortStudentIds.length > 0) {
    await writer
      .from('student_profiles')
      .update({ assigned_advisor_id: null })
      .in('user_id', cohortStudentIds);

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
      .then((res) => res);

    await writer
      .from('profiles')
      .update({ updated_at: now })
      .in('id', [...cohortStudentIds, ...prevAdvisorIds]);
  } else if (prevAdvisorIds.length > 0) {
    await writer
      .from('profiles')
      .update({ updated_at: now })
      .in('id', prevAdvisorIds);
  }

  await writer.from('audit_events').insert({
    actor_id: ctx.userId,
    action: 'cohort_advisor_unassigned',
    entity_type: 'adviser_assignment',
    entity_id: String(levelNum),
    metadata: {
      previous_advisor_ids: prevAdvisorIds,
      previous_advisor_name: previousAdvisorName,
      department_id: ctx.departmentId,
      level: levelNum,
      unassigned_count: cohortStudentIds.length,
      reason,
    },
  });

  const cohortData = await getHodCohortManagementData(ctx);
  return NextResponse.json({
    ok: true,
    level: levelNum,
    previousAdvisorName,
    unassignedCount: cohortStudentIds.length,
    ...cohortData,
  });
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
    action?: 'assign' | 'unassign';
    level?: number | string;
    newAdvisorStaffId?: string;
    lecturerId?: string;
    reason?: string;
    confirmedReplace?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const writer = ctx.service ?? ctx.supabase;
  let levelNum = Number.parseInt(String(body.level ?? '').replace(/\D+/g, ''), 10);

  if (body.action === 'unassign' && !VALID_LEVELS.has(levelNum) && body.lecturerId) {
    const { data: activeLecAssign } = await writer
      .from('adviser_assignments')
      .select('level')
      .eq('department_id', ctx.departmentId)
      .eq('lecturer_id', body.lecturerId.trim())
      .is('ends_at', null)
      .limit(1)
      .maybeSingle();
    if (activeLecAssign?.level) {
      levelNum = activeLecAssign.level;
    }
  }

  if (!VALID_LEVELS.has(levelNum)) {
    return NextResponse.json(
      { error: 'Select a valid cohort level (100 – 400 Level).' },
      { status: 400 }
    );
  }

  const reason =
    (body.reason || '').trim() ||
    (body.action === 'unassign'
      ? `${levelNum} Level advisor unassigned by Head of Department`
      : `${levelNum} Level cohort advisor assigned by Head of Department`);

  if (body.action === 'unassign') {
    return performUnassign(ctx, levelNum, reason);
  }

  const newAdvisorStaffId = (body.newAdvisorStaffId || '').trim().toUpperCase();
  if (!newAdvisorStaffId) {
    return NextResponse.json(
      { error: 'Select a departmental lecturer to assign to this cohort.' },
      { status: 400 }
    );
  }

  const { data: newAdvisor } = await writer
    .from('profiles')
    .select('id, full_name, staff_id, department_id, role')
    .eq('staff_id', newAdvisorStaffId)
    .eq('role', 'lecturer')
    .maybeSingle();

  if (!newAdvisor) {
    return NextResponse.json(
      { error: 'The selected departmental lecturer was not found.' },
      { status: 404 }
    );
  }

  // Enforce 1-level-per-lecturer, lecturer-only, and strict same-department rules via shared guard
  const { data: existingAdvisorAssignments } = await writer
    .from('adviser_assignments')
    .select('id, department_id, level')
    .eq('lecturer_id', newAdvisor.id)
    .is('ends_at', null);

  const guardCheck = validateCohortAssignment({
    actorRole: ctx.profile.role,
    actorDepartmentId: ctx.departmentId,
    targetDepartmentId: ctx.departmentId,
    targetLevel: levelNum,
    lecturerDepartmentId: newAdvisor.department_id,
    lecturerRole: newAdvisor.role,
    lecturerExistingActiveLevels: (existingAdvisorAssignments ?? []).map((a) => ({
      department_id: a.department_id,
      level: a.level,
    })),
  });

  if (!guardCheck.ok) {
    return NextResponse.json(
      {
        error: guardCheck.error,
        code: guardCheck.status === 409 ? 'ALREADY_ASSIGNED' : 'VALIDATION_ERROR',
        title: guardCheck.status === 409 ? 'Already assigned' : 'Assignment blocked',
      },
      { status: guardCheck.status }
    );
  }

  if (guardCheck.idempotentNoOp) {
    return NextResponse.json(
      {
        error: `${newAdvisor.full_name} is already assigned to ${levelNum} Level in this department.`,
        code: 'ALREADY_ASSIGNED',
        title: 'Already assigned',
      },
      { status: 409 }
    );
  }

  // Check if this (department_id, level) already has another active level advisor
  const { data: currentCohortAssign } = await writer
    .from('adviser_assignments')
    .select('lecturer_id')
    .eq('department_id', ctx.departmentId)
    .eq('level', levelNum)
    .is('ends_at', null)
    .neq('lecturer_id', newAdvisor.id)
    .limit(1)
    .maybeSingle();

  if (currentCohortAssign?.lecturer_id && !body.confirmedReplace) {
    const { data: currentAdvisorProfile } = await writer
      .from('profiles')
      .select('id, full_name, staff_id, email, role, department_id, faculty_id')
      .eq('id', currentCohortAssign.lecturer_id)
      .maybeSingle();

    return NextResponse.json(
      {
        error: `${
          currentAdvisorProfile?.full_name || 'Another lecturer'
        } is already assigned to ${levelNum} Level. Continuing will unassign them (returning them to Unassigned Lecturer) and assign ${newAdvisor.full_name} instead.`,
        code: 'ROLE_OCCUPIED',
        title: `${levelNum} Level advisor already assigned`,
        currentHolder: currentAdvisorProfile ?? undefined,
      },
      { status: 409 }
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
    const conflict = /unique|duplicate|adviser_assignments_one_active_level_idx/i.test(
      assignErr.message
    );
    return NextResponse.json(
      {
        error: conflict
          ? `${newAdvisor.full_name} is already assigned to another cohort level. Unassign them first.`
          : assignErr.message || 'Could not record cohort advisor assignment.',
      },
      { status: conflict ? 409 : 500 }
    );
  }

  // 3. Bulk-assign every student in the level cohort, archive old active chats, open new active chats
  if (cohortStudentIds.length > 0) {
    try {
      const archiveRes = await writer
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

      if (!archiveRes.error) {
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
      }
    } catch {
      // Do not fail cohort advisor assignment if chats schema cache is temporarily reloading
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
      href: `/dashboard/messages?chatWith=${encodeURIComponent(newAdvisor.id)}`,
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

export async function DELETE(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'hod') {
    return NextResponse.json(
      { error: 'Only a Head of Department may unassign cohort level advisors.' },
      { status: 403 }
    );
  }
  if (!ctx.departmentId) {
    return NextResponse.json(
      { error: 'Your HOD account is not linked to an academic department.' },
      { status: 400 }
    );
  }

  const { searchParams } = new URL(request.url);
  const levelNum = Number.parseInt((searchParams.get('level') || '').replace(/\D+/g, ''), 10);
  if (!VALID_LEVELS.has(levelNum)) {
    return NextResponse.json(
      { error: 'Select a valid cohort level (100 – 400 Level).' },
      { status: 400 }
    );
  }

  return performUnassign(
    ctx,
    levelNum,
    `${levelNum} Level advisor unassigned by Head of Department`
  );
}
