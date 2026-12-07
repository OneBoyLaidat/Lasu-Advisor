import { NextResponse } from 'next/server';
import {
  getAdminStaffManagementData,
  getAuthenticatedPortalContext,
} from '@/lib/portal/server';
import type { Role } from '@/lib/types';

export const dynamic = 'force-dynamic';

type StaffRole = Exclude<Role, 'student'>;
const VALID_STAFF_ROLES = new Set<StaffRole>(['lecturer', 'hod', 'dean', 'admin']);

type CreateStaffPayload = {
  fullName?: string;
  email?: string;
  password?: string;
  staffId?: string;
  role?: StaffRole;
  departmentId?: string | null;
  facultyId?: string | null;
};

type UpdateStaffPayload = {
  staffUserId?: string;
  fullName?: string;
  role?: StaffRole;
  departmentId?: string | null;
  facultyId?: string | null;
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
        { error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server to manage staff accounts.' },
        { status: 503 }
      ),
    };
  }
  return { ctx, service: ctx.service };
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
      { error: 'Level Advisors and Heads of Department must be assigned to a department.' },
      { status: 400 }
    );
  }

  if (role === 'dean' && !facultyId) {
    return NextResponse.json(
      { error: 'Faculty Deans must be assigned to a faculty.' },
      { status: 400 }
    );
  }

  if (role === 'admin') {
    departmentId = null;
  }

  const { data: existingStaff } = await guard.service
    .from('profiles')
    .select('id')
    .eq('staff_id', staffId)
    .maybeSingle();
  if (existingStaff) {
    return NextResponse.json(
      { error: `Staff ID ${staffId} is already assigned to another account.` },
      { status: 409 }
    );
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
    return NextResponse.json({ error: insertErr.message }, { status: 400 });
  }

  await guard.service.from('audit_events').insert({
    actor_id: guard.ctx.userId,
    action: 'staff_account_created',
    entity_type: 'profile',
    entity_id: createdAuth.user.id,
    metadata: { role, staff_id: staffId, department_id: departmentId, faculty_id: facultyId },
  });

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json(
    { ok: true, id: createdAuth.user.id, ...data },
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
  if (staffUserId === guard.ctx.userId && role !== 'admin') {
    return NextResponse.json(
      { error: 'You cannot remove your own Administrator role while signed in.' },
      { status: 400 }
    );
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
      { error: 'Level Advisors and Heads of Department must belong to a department.' },
      { status: 400 }
    );
  }

  if (role === 'dean' && !facultyId) {
    return NextResponse.json(
      { error: 'Faculty Deans must belong to a faculty.' },
      { status: 400 }
    );
  }

  if (role === 'admin') {
    departmentId = null;
  }

  const nextName =
    payload.fullName && payload.fullName.trim().length >= 2
      ? payload.fullName.trim()
      : existingProfile.full_name;

  // Idempotent no-op check if role/department/faculty/name did not change
  const noChange =
    existingProfile.full_name === nextName &&
    existingProfile.role === role &&
    existingProfile.department_id === departmentId &&
    existingProfile.faculty_id === facultyId;

  if (!noChange) {
    const { error: updateErr } = await guard.service
      .from('profiles')
      .update({
        full_name: nextName,
        role,
        department_id: departmentId,
        faculty_id: facultyId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', staffUserId);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 400 });
    }

    // If staff member left lecturer role or changed department, end active cohort assignments cleanly
    if (role !== 'lecturer' || departmentId !== existingProfile.department_id) {
      const now = new Date().toISOString();
      await guard.service
        .from('adviser_assignments')
        .update({ ends_at: now })
        .eq('lecturer_id', staffUserId)
        .is('ends_at', null);

      await guard.service
        .from('student_profiles')
        .update({ assigned_advisor_id: null })
        .eq('assigned_advisor_id', staffUserId);
    }

    await guard.service.from('audit_events').insert({
      actor_id: guard.ctx.userId,
      action: 'staff_account_updated',
      entity_type: 'profile',
      entity_id: staffUserId,
      metadata: { role, department_id: departmentId, faculty_id: facultyId },
    });
  }

  const data = await getAdminStaffManagementData(guard.ctx);
  return NextResponse.json({ ok: true, ...data });
}
