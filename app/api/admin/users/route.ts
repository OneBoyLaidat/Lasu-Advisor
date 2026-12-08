import { NextResponse } from 'next/server';
import { syncAuthRoleMetadata } from '@/lib/portal/role-transitions';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';
import {
  validateInitialLevelCohortSlot,
  validateSingleHolderRoleTransition,
  type RoleHolderSummary,
  type StaffRole,
} from '@/lib/scope';

export const dynamic = 'force-dynamic';

const VALID_STAFF_ROLES = new Set<StaffRole>(['lecturer', 'hod', 'dean', 'admin']);

async function requireAdmin() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
  }
  if (ctx.incomplete) {
    return { error: NextResponse.json({ error: 'Profile incomplete' }, { status: 409 }) };
  }
  if (ctx.profile.role !== 'admin') {
    return {
      error: NextResponse.json(
        { error: 'Administrator access required.' },
        { status: 403 }
      ),
    };
  }
  return { ctx };
}

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const { searchParams } = new URL(request.url);
  const roleParam = (searchParams.get('role') || 'all').trim().toLowerCase();
  const deptParam = (searchParams.get('department') || '').trim();
  const search = (searchParams.get('search') || '').trim().toLowerCase();
  const page = Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(searchParams.get('pageSize') || '25', 10) || 25)
  );

  const data = await getAdminStaffManagementData(guard.ctx);

  const filtered = data.staff.filter((member) => {
    if (roleParam && roleParam !== 'all') {
      if (roleParam === 'level_advisor') {
        if (member.advisor_position !== 'level_advisor') return false;
      } else if (roleParam === 'unassigned_lecturer') {
        if (member.advisor_position !== 'unassigned_lecturer') return false;
      } else if (member.role !== roleParam) {
        return false;
      }
    }

    if (deptParam && deptParam !== 'all') {
      if (member.department_id !== deptParam && member.department_name !== deptParam) {
        return false;
      }
    }

    if (search) {
      const hay = `${member.full_name} ${member.email} ${member.staff_id} ${
        member.department_name || ''
      } ${member.faculty_name || ''} ${member.assigned_class_label}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }

    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const users = filtered.slice(start, start + pageSize);

  return NextResponse.json({
    users,
    total,
    page: safePage,
    pageSize,
    totalPages,
    stats: data.stats,
    faculties: data.faculties,
    departments: data.departments,
    classes: data.classes,
  });
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  if (!guard.ctx.service) {
    return NextResponse.json(
      {
        error:
          'SUPABASE_SERVICE_ROLE_KEY is required on the server to provision staff accounts.',
      },
      { status: 503 }
    );
  }
  const service = guard.ctx.service;

  let payload: {
    fullName?: string;
    email?: string;
    password?: string;
    staffId?: string;
    role?: StaffRole;
    departmentId?: string | null;
    facultyId?: string | null;
    initialLevel?: number | string | null;
    confirmedReplace?: boolean;
    fallbackDepartmentId?: string | null;
  };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const fullName = (payload.fullName || '').trim();
  const email = (payload.email || '').trim().toLowerCase();
  const password = payload.password || '';
  const staffId = (payload.staffId || '').trim().toUpperCase();
  const role: StaffRole = payload.role ?? 'lecturer';

  if (fullName.length < 2) {
    return NextResponse.json(
      { error: 'Enter the staff member full name.' },
      { status: 400 }
    );
  }
  if (!email || !email.includes('@')) {
    return NextResponse.json(
      { error: 'Enter a valid institutional staff email address.' },
      { status: 400 }
    );
  }
  if (staffId.length < 3) {
    return NextResponse.json(
      { error: 'Enter a valid Staff ID (e.g. LASU/CSC/014).' },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: 'Initial staff password must be at least 8 characters.' },
      { status: 400 }
    );
  }
  if (!VALID_STAFF_ROLES.has(role)) {
    return NextResponse.json(
      { error: 'Select a valid staff role (lecturer, hod, dean, or admin).' },
      { status: 400 }
    );
  }

  let departmentId = payload.departmentId?.trim() || null;
  let facultyId = payload.facultyId?.trim() || null;
  let deptName = '';

  if (role === 'admin') {
    departmentId = null;
    facultyId = null;
  } else if (role === 'dean') {
    departmentId = null;
  }

  if (departmentId) {
    const { data: dept } = await service
      .from('departments')
      .select('id, faculty_id, name')
      .eq('id', departmentId)
      .maybeSingle();
    if (!dept) {
      return NextResponse.json(
        { error: 'Selected department was not found.' },
        { status: 400 }
      );
    }
    facultyId = dept.faculty_id;
    deptName = dept.name;
  } else if (role === 'lecturer' || role === 'hod') {
    return NextResponse.json(
      {
        error:
          'Lecturers, Level Advisors, and Heads of Department must be assigned to a department.',
      },
      { status: 400 }
    );
  }

  if (role === 'dean' && !facultyId) {
    return NextResponse.json(
      { error: 'Faculty Deans must be assigned to a faculty.' },
      { status: 400 }
    );
  }

  const { data: existingStaffId } = await service
    .from('profiles')
    .select('id')
    .eq('staff_id', staffId)
    .maybeSingle();
  if (existingStaffId) {
    return NextResponse.json(
      {
        error: `Staff ID ${staffId} is already assigned to another account.`,
        code: 'ALREADY_ASSIGNED',
        title: 'Already assigned',
      },
      { status: 409 }
    );
  }

  const [staffRes, deptsRes, facsRes, activeAssignmentsRes] = await Promise.all([
    service
      .from('profiles')
      .select('id, full_name, staff_id, email, role, department_id, faculty_id')
      .in('role', ['lecturer', 'hod', 'dean', 'admin']),
    service.from('departments').select('id, name, faculty_id'),
    service.from('faculties').select('id, name'),
    service
      .from('adviser_assignments')
      .select('lecturer_id, department_id, level')
      .is('ends_at', null),
  ]);

  const deptMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d]));
  const facMap = new Map((facsRes.data ?? []).map((f) => [f.id, f.name]));
  const staffNameMap = new Map((staffRes.data ?? []).map((s) => [s.id, s.full_name]));

  const existingStaff: RoleHolderSummary[] = (staffRes.data ?? []).map((s) => ({
    id: s.id,
    full_name: s.full_name,
    staff_id: s.staff_id,
    email: s.email,
    role: s.role as StaffRole,
    department_id: s.department_id,
    department_name: s.department_id ? deptMap.get(s.department_id)?.name ?? null : null,
    faculty_id: s.faculty_id,
    faculty_name: s.faculty_id ? facMap.get(s.faculty_id) ?? null : null,
  }));

  const cardinalityValidation = validateSingleHolderRoleTransition({
    actorUserId: guard.ctx.userId,
    targetUserId: null,
    nextRole: role,
    nextDepartmentId: departmentId,
    nextFacultyId: facultyId,
    existingStaff,
    confirmedReplace: Boolean(payload.confirmedReplace),
    fallbackDepartmentId: payload.fallbackDepartmentId ?? null,
    validDepartmentIds: new Set((deptsRes.data ?? []).map((d) => d.id)),
  });

  if (!cardinalityValidation.ok) {
    return NextResponse.json(
      {
        error: cardinalityValidation.message,
        code: cardinalityValidation.code,
        title: cardinalityValidation.title,
        currentHolder: cardinalityValidation.currentHolder,
        requiresFallbackDepartment:
          cardinalityValidation.requiresFallbackDepartment ?? false,
      },
      { status: cardinalityValidation.status }
    );
  }

  const rawLevel = payload.initialLevel
    ? Number.parseInt(String(payload.initialLevel).replace(/\D+/g, ''), 10)
    : null;

  if (role === 'lecturer' && rawLevel) {
    const classCheck = validateInitialLevelCohortSlot({
      departmentId,
      departmentName: deptName,
      level: rawLevel,
      existingClasses: (activeAssignmentsRes.data ?? []).map((a) => ({
        department_id: a.department_id,
        level: a.level,
        assigned_advisor_id: a.lecturer_id,
        assigned_advisor_name: staffNameMap.get(a.lecturer_id) ?? null,
      })),
    });

    if (!classCheck.ok) {
      return NextResponse.json(
        {
          error: classCheck.message,
          code: classCheck.code,
          title: classCheck.title,
        },
        { status: classCheck.status }
      );
    }
  }

  const displaced = cardinalityValidation.displacedHolder;
  const now = new Date().toISOString();
  let demotedPrevSnapshot: {
    id: string;
    role: StaffRole;
    department_id: string | null;
    faculty_id: string | null;
  } | null = null;

  if (displaced) {
    const fallbackDeptId =
      displaced.role === 'dean'
        ? payload.fallbackDepartmentId?.trim() || null
        : displaced.department_id;
    const fallbackDept = fallbackDeptId ? deptMap.get(fallbackDeptId) : null;
    const nextDisplacedFacultyId = fallbackDept?.faculty_id ?? displaced.faculty_id;

    demotedPrevSnapshot = {
      id: displaced.id,
      role: displaced.role,
      department_id: displaced.department_id,
      faculty_id: displaced.faculty_id,
    };

    const { error: demoteErr } = await service
      .from('profiles')
      .update({
        role: 'lecturer',
        department_id: fallbackDeptId,
        faculty_id: nextDisplacedFacultyId,
        updated_at: now,
      })
      .eq('id', displaced.id);

    if (demoteErr) {
      return NextResponse.json({ error: demoteErr.message }, { status: 400 });
    }
    await syncAuthRoleMetadata(service, displaced.id, 'lecturer');
  }

  const { data: createdAuth, error: authErr } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      account_type: 'staff',
      full_name: fullName,
      staff_id: staffId,
      role,
    },
  });

  if (authErr || !createdAuth.user) {
    if (demotedPrevSnapshot) {
      await service
        .from('profiles')
        .update({
          role: demotedPrevSnapshot.role,
          department_id: demotedPrevSnapshot.department_id,
          faculty_id: demotedPrevSnapshot.faculty_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', demotedPrevSnapshot.id);
      await syncAuthRoleMetadata(
        service,
        demotedPrevSnapshot.id,
        demotedPrevSnapshot.role
      );
    }
    const msg = authErr?.message || 'Could not create staff auth user.';
    const status = /already|exists|registered/i.test(msg) ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }

  const { error: insertErr } = await service.from('profiles').insert({
    id: createdAuth.user.id,
    full_name: fullName,
    email,
    staff_id: staffId,
    role,
    department_id: departmentId,
    faculty_id: facultyId,
  });

  if (insertErr) {
    await service.auth.admin.deleteUser(createdAuth.user.id);
    if (demotedPrevSnapshot) {
      await service
        .from('profiles')
        .update({
          role: demotedPrevSnapshot.role,
          department_id: demotedPrevSnapshot.department_id,
          faculty_id: demotedPrevSnapshot.faculty_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', demotedPrevSnapshot.id);
      await syncAuthRoleMetadata(
        service,
        demotedPrevSnapshot.id,
        demotedPrevSnapshot.role
      );
    }
    return NextResponse.json({ error: insertErr.message }, { status: 400 });
  }

  // Optional initial Level Advisor class cohort assignment when provisioning an unassigned Lecturer
  if (
    role === 'lecturer' &&
    departmentId &&
    rawLevel &&
    [100, 200, 300, 400].includes(rawLevel)
  ) {
    const { error: assignErr } = await service.from('adviser_assignments').insert({
      lecturer_id: createdAuth.user.id,
      department_id: departmentId,
      programme: deptName || 'Department Cohort',
      admission_session: 'ALL',
      level: rawLevel,
    });

    if (!assignErr) {
      const { data: deptStudents } = await service
        .from('profiles')
        .select('id')
        .eq('role', 'student')
        .eq('department_id', departmentId);

      const deptStudentIds = (deptStudents ?? []).map((s) => s.id);
      if (deptStudentIds.length > 0) {
        const { data: cohortStudents } = await service
          .from('student_profiles')
          .select('user_id')
          .in('user_id', deptStudentIds)
          .eq('level', rawLevel);

        const cohortStudentIds = (cohortStudents ?? []).map((s) => s.user_id);
        if (cohortStudentIds.length > 0) {
          try {
            await service
              .from('chats')
              .update({
                status: 'archived',
                archived_at: now,
                archived_reason: `${rawLevel} Level advisor assigned`,
                updated_at: now,
              })
              .in('student_id', cohortStudentIds)
              .eq('chat_kind', 'student_advisor')
              .eq('status', 'active')
              .neq('advisor_id', createdAuth.user.id);

            await service.from('chats').insert(
              cohortStudentIds.map((sid) => ({
                student_id: sid,
                advisor_id: createdAuth.user.id,
                chat_kind: 'student_advisor' as const,
                status: 'active' as const,
              }))
            );
          } catch {
            // Non-blocking if chats table is awaiting schema cache reload
          }

          await service
            .from('student_profiles')
            .update({ assigned_advisor_id: createdAuth.user.id })
            .in('user_id', cohortStudentIds);
        }
      }
    }
  }

  if (displaced) {
    await service.from('notifications').insert({
      user_id: displaced.id,
      kind: 'system',
      title: 'Leadership role reassigned',
      body: `Your ${displaced.role.toUpperCase()} role was reassigned to ${fullName}. You have been returned to regular Lecturer status.`,
      href: '/dashboard/profile',
      metadata: { previous_role: displaced.role, replaced_by: createdAuth.user.id },
    });

    await service.from('audit_events').insert({
      actor_id: guard.ctx.userId,
      action: 'staff_role_demoted',
      entity_type: 'profile',
      entity_id: displaced.id,
      metadata: {
        previous_role: displaced.role,
        new_role: 'lecturer',
        replaced_by: createdAuth.user.id,
      },
    });
  }

  await service.from('audit_events').insert({
    actor_id: guard.ctx.userId,
    action: 'staff_account_created',
    entity_type: 'profile',
    entity_id: createdAuth.user.id,
    metadata: {
      role,
      staff_id: staffId,
      department_id: departmentId,
      faculty_id: facultyId,
      initial_level: rawLevel,
      displaced_holder_id: displaced?.id ?? null,
    },
  });

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json(
    {
      ok: true,
      id: createdAuth.user.id,
      displacedHolderName: displaced?.full_name ?? null,
      ...data,
    },
    { status: 201 }
  );
}
