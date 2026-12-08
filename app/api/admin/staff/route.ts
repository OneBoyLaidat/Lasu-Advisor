import { NextResponse } from 'next/server';
import {
  cleanupAdvisorCohortAndChats,
  syncAuthRoleMetadata,
} from '@/lib/portal/role-transitions';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';
import {
  validateSingleHolderRoleTransition,
  type RoleHolderSummary,
  type StaffRole,
} from '@/lib/scope';

export const dynamic = 'force-dynamic';

const VALID_STAFF_ROLES = new Set<StaffRole>(['lecturer', 'hod', 'dean', 'admin']);

type CreateStaffPayload = {
  fullName?: string;
  email?: string;
  password?: string;
  staffId?: string;
  role?: StaffRole;
  departmentId?: string | null;
  facultyId?: string | null;
  confirmedReplace?: boolean;
  fallbackDepartmentId?: string | null;
};

type UpdateStaffPayload = {
  staffUserId?: string;
  fullName?: string;
  role?: StaffRole;
  departmentId?: string | null;
  facultyId?: string | null;
  confirmedReplace?: boolean;
  fallbackDepartmentId?: string | null;
};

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
  if (!ctx.service) {
    return {
      error: NextResponse.json(
        {
          error:
            'SUPABASE_SERVICE_ROLE_KEY is required on the server to manage staff accounts.',
        },
        { status: 503 }
      ),
    };
  }
  return { ctx, service: ctx.service };
}

async function fetchCardinalityContext(
  service: NonNullable<
    Extract<
      Awaited<ReturnType<typeof getAuthenticatedPortalContext>>,
      { authenticated: true; incomplete: false }
    >['service']
  >
) {
  const [staffRes, deptsRes, facsRes] = await Promise.all([
    service
      .from('profiles')
      .select('id, full_name, staff_id, email, role, department_id, faculty_id')
      .in('role', ['lecturer', 'hod', 'dean', 'admin']),
    service.from('departments').select('id, name, faculty_id'),
    service.from('faculties').select('id, name'),
  ]);

  const deptMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d]));
  const facMap = new Map((facsRes.data ?? []).map((f) => [f.id, f.name]));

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

  return {
    existingStaff,
    deptMap,
    facMap,
    validDepartmentIds: new Set((deptsRes.data ?? []).map((d) => d.id)),
  };
}

export async function GET() {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  let payload: CreateStaffPayload;
  try {
    payload = (await request.json()) as CreateStaffPayload;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const fullName = (payload.fullName || '').trim();
  const email = (payload.email || '').trim().toLowerCase();
  const password = payload.password || '';
  const staffId = (payload.staffId || '').trim().toUpperCase();
  const role = payload.role;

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
  if (!role || !VALID_STAFF_ROLES.has(role)) {
    return NextResponse.json(
      { error: 'Select a valid staff role (lecturer, hod, dean, or admin).' },
      { status: 400 }
    );
  }

  let departmentId = payload.departmentId?.trim() || null;
  let facultyId = payload.facultyId?.trim() || null;

  if (role === 'admin') {
    departmentId = null;
    facultyId = null;
  } else if (role === 'dean') {
    departmentId = null;
  }

  if (departmentId) {
    const { data: dept } = await guard.service
      .from('departments')
      .select('id, faculty_id')
      .eq('id', departmentId)
      .maybeSingle();
    if (!dept) {
      return NextResponse.json(
        { error: 'Selected department was not found.' },
        { status: 400 }
      );
    }
    facultyId = dept.faculty_id;
  } else if (role === 'lecturer' || role === 'hod') {
    return NextResponse.json(
      { error: 'Lecturers and Heads of Department must be assigned to a department.' },
      { status: 400 }
    );
  }

  if (role === 'dean' && !facultyId) {
    return NextResponse.json(
      { error: 'Faculty Deans must be assigned to a faculty.' },
      { status: 400 }
    );
  }

  const { data: existingStaffId } = await guard.service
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

  const cardinality = await fetchCardinalityContext(guard.service);
  const validation = validateSingleHolderRoleTransition({
    actorUserId: guard.ctx.userId,
    targetUserId: null,
    nextRole: role,
    nextDepartmentId: departmentId,
    nextFacultyId: facultyId,
    existingStaff: cardinality.existingStaff,
    confirmedReplace: Boolean(payload.confirmedReplace),
    fallbackDepartmentId: payload.fallbackDepartmentId ?? null,
    validDepartmentIds: cardinality.validDepartmentIds,
  });

  if (!validation.ok) {
    return NextResponse.json(
      {
        error: validation.message,
        code: validation.code,
        title: validation.title,
        currentHolder: validation.currentHolder,
        requiresFallbackDepartment: validation.requiresFallbackDepartment ?? false,
      },
      { status: validation.status }
    );
  }

  const displaced = validation.displacedHolder;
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
    const fallbackDept = fallbackDeptId ? cardinality.deptMap.get(fallbackDeptId) : null;
    const nextDisplacedFacultyId = fallbackDept?.faculty_id ?? displaced.faculty_id;

    demotedPrevSnapshot = {
      id: displaced.id,
      role: displaced.role,
      department_id: displaced.department_id,
      faculty_id: displaced.faculty_id,
    };

    const { error: demoteErr } = await guard.service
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
    await syncAuthRoleMetadata(guard.service, displaced.id, 'lecturer');
  }

  const { data: createdAuth, error: authErr } =
    await guard.service.auth.admin.createUser({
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
      await guard.service
        .from('profiles')
        .update({
          role: demotedPrevSnapshot.role,
          department_id: demotedPrevSnapshot.department_id,
          faculty_id: demotedPrevSnapshot.faculty_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', demotedPrevSnapshot.id);
      await syncAuthRoleMetadata(
        guard.service,
        demotedPrevSnapshot.id,
        demotedPrevSnapshot.role
      );
    }
    const msg = authErr?.message || 'Could not create staff auth user.';
    const status = /already|exists|registered/i.test(msg) ? 409 : 400;
    return NextResponse.json({ error: msg }, { status });
  }

  const { error: insertErr } = await guard.service.from('profiles').insert({
    id: createdAuth.user.id,
    full_name: fullName,
    email,
    staff_id: staffId,
    role,
    department_id: departmentId,
    faculty_id: facultyId,
  });

  if (insertErr) {
    await guard.service.auth.admin.deleteUser(createdAuth.user.id);
    if (demotedPrevSnapshot) {
      await guard.service
        .from('profiles')
        .update({
          role: demotedPrevSnapshot.role,
          department_id: demotedPrevSnapshot.department_id,
          faculty_id: demotedPrevSnapshot.faculty_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', demotedPrevSnapshot.id);
      await syncAuthRoleMetadata(
        guard.service,
        demotedPrevSnapshot.id,
        demotedPrevSnapshot.role
      );
    }
    return NextResponse.json({ error: insertErr.message }, { status: 400 });
  }

  if (displaced) {
    await guard.service.from('notifications').insert({
      user_id: displaced.id,
      kind: 'system',
      title: 'Leadership role reassigned',
      body: `Your ${displaced.role.toUpperCase()} role was reassigned to ${fullName}. You have been returned to regular Lecturer status.`,
      href: '/dashboard/profile',
      metadata: { previous_role: displaced.role, replaced_by: createdAuth.user.id },
    });

    await guard.service.from('audit_events').insert({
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

  await guard.service.from('audit_events').insert({
    actor_id: guard.ctx.userId,
    action: 'staff_account_created',
    entity_type: 'profile',
    entity_id: createdAuth.user.id,
    metadata: {
      role,
      staff_id: staffId,
      department_id: departmentId,
      faculty_id: facultyId,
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

export async function PATCH(request: Request) {
  const guard = await requireAdmin();
  if ('error' in guard) return guard.error;

  let payload: UpdateStaffPayload;
  try {
    payload = (await request.json()) as UpdateStaffPayload;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const staffUserId = (payload.staffUserId || '').trim();
  const role = payload.role;
  if (!staffUserId) {
    return NextResponse.json({ error: 'Staff user ID is required.' }, { status: 400 });
  }
  if (!role || !VALID_STAFF_ROLES.has(role)) {
    return NextResponse.json({ error: 'Select a valid staff role.' }, { status: 400 });
  }

  const { data: existingProfile } = await guard.service
    .from('profiles')
    .select('id, role, full_name, department_id, faculty_id')
    .eq('id', staffUserId)
    .neq('role', 'student')
    .maybeSingle();

  if (!existingProfile) {
    return NextResponse.json({ error: 'Staff profile not found.' }, { status: 404 });
  }

  let departmentId =
    payload.departmentId !== undefined
      ? payload.departmentId?.trim() || null
      : existingProfile.department_id;
  let facultyId =
    payload.facultyId !== undefined
      ? payload.facultyId?.trim() || null
      : existingProfile.faculty_id;

  if (role === 'admin') {
    departmentId = null;
    facultyId = null;
  } else if (role === 'dean') {
    departmentId = null;
  }

  if (departmentId) {
    const { data: dept } = await guard.service
      .from('departments')
      .select('id, faculty_id')
      .eq('id', departmentId)
      .maybeSingle();
    if (!dept) {
      return NextResponse.json(
        { error: 'Selected department was not found.' },
        { status: 400 }
      );
    }
    facultyId = dept.faculty_id;
  } else if (role === 'lecturer' || role === 'hod') {
    return NextResponse.json(
      { error: 'Lecturers and Heads of Department must belong to a department.' },
      { status: 400 }
    );
  }

  if (role === 'dean' && !facultyId) {
    return NextResponse.json(
      { error: 'Faculty Deans must belong to a faculty.' },
      { status: 400 }
    );
  }

  const nextName =
    payload.fullName && payload.fullName.trim().length >= 2
      ? payload.fullName.trim()
      : existingProfile.full_name;

  const cardinality = await fetchCardinalityContext(guard.service);
  const validation = validateSingleHolderRoleTransition({
    actorUserId: guard.ctx.userId,
    targetUserId: existingProfile.id,
    targetCurrentRole: existingProfile.role,
    targetCurrentDepartmentId: existingProfile.department_id,
    targetCurrentFacultyId: existingProfile.faculty_id,
    targetFullName: existingProfile.full_name,
    nextRole: role,
    nextDepartmentId: departmentId,
    nextFacultyId: facultyId,
    existingStaff: cardinality.existingStaff,
    confirmedReplace: Boolean(payload.confirmedReplace),
    fallbackDepartmentId: payload.fallbackDepartmentId ?? null,
    validDepartmentIds: cardinality.validDepartmentIds,
  });

  // Allow name-only change even if role/placement matched
  const nameOnlyChange =
    !validation.ok &&
    validation.code === 'ALREADY_ASSIGNED' &&
    nextName !== existingProfile.full_name;

  if (!validation.ok && !nameOnlyChange) {
    return NextResponse.json(
      {
        error: validation.message,
        code: validation.code,
        title: validation.title,
        currentHolder: validation.currentHolder,
        requiresFallbackDepartment: validation.requiresFallbackDepartment ?? false,
      },
      { status: validation.status }
    );
  }

  const displaced = validation.ok ? validation.displacedHolder : null;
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
    const fallbackDept = fallbackDeptId ? cardinality.deptMap.get(fallbackDeptId) : null;
    const nextDisplacedFacultyId = fallbackDept?.faculty_id ?? displaced.faculty_id;

    demotedPrevSnapshot = {
      id: displaced.id,
      role: displaced.role,
      department_id: displaced.department_id,
      faculty_id: displaced.faculty_id,
    };

    const { error: demoteErr } = await guard.service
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
    await syncAuthRoleMetadata(guard.service, displaced.id, 'lecturer');
  }

  const { error: updateErr } = await guard.service
    .from('profiles')
    .update({
      full_name: nextName,
      role,
      department_id: departmentId,
      faculty_id: facultyId,
      updated_at: now,
    })
    .eq('id', staffUserId);

  if (updateErr) {
    if (demotedPrevSnapshot) {
      await guard.service
        .from('profiles')
        .update({
          role: demotedPrevSnapshot.role,
          department_id: demotedPrevSnapshot.department_id,
          faculty_id: demotedPrevSnapshot.faculty_id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', demotedPrevSnapshot.id);
      await syncAuthRoleMetadata(
        guard.service,
        demotedPrevSnapshot.id,
        demotedPrevSnapshot.role
      );
    }
    return NextResponse.json({ error: updateErr.message }, { status: 400 });
  }

  await syncAuthRoleMetadata(guard.service, staffUserId, role);

  // If staff member left lecturer role or changed department, clean up cohort links & archive chats
  if (role !== 'lecturer' || departmentId !== existingProfile.department_id) {
    await cleanupAdvisorCohortAndChats(guard.service, {
      lecturerId: staffUserId,
      lecturerName: nextName,
      reason:
        role !== 'lecturer'
          ? `Role updated from Lecturer to ${role.toUpperCase()}`
          : 'Transferred to another department',
    });
  }

  if (displaced) {
    await guard.service.from('notifications').insert({
      user_id: displaced.id,
      kind: 'system',
      title: 'Leadership role reassigned',
      body: `Your ${displaced.role.toUpperCase()} role was reassigned to ${nextName}. You have been returned to regular Lecturer status.`,
      href: '/dashboard/profile',
      metadata: { previous_role: displaced.role, replaced_by: staffUserId },
    });

    await guard.service.from('audit_events').insert({
      actor_id: guard.ctx.userId,
      action: 'staff_role_demoted',
      entity_type: 'profile',
      entity_id: displaced.id,
      metadata: {
        previous_role: displaced.role,
        new_role: 'lecturer',
        replaced_by: staffUserId,
      },
    });
  }

  await guard.service.from('audit_events').insert({
    actor_id: guard.ctx.userId,
    action: 'staff_account_updated',
    entity_type: 'profile',
    entity_id: staffUserId,
    metadata: {
      role,
      department_id: departmentId,
      faculty_id: facultyId,
      displaced_holder_id: displaced?.id ?? null,
    },
  });

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json({
    ok: true,
    displacedHolderName: displaced?.full_name ?? null,
    ...data,
  });
}
