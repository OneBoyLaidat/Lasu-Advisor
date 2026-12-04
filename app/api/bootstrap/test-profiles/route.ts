import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { studentAuthEmail } from '@/lib/identity';

export const dynamic = 'force-dynamic';

const PASSWORD = 'LasuTest!2026';
const STAFF = [
  { key: 'lecturer', fullName: 'Dr. Amina Bello', email: 'lecturer.test@lasuadvisor.test', staffId: 'TEST/LECT/001', role: 'lecturer' },
  { key: 'hod', fullName: 'Dr. Chinedu Okafor', email: 'hod.test@lasuadvisor.test', staffId: 'TEST/HOD/001', role: 'hod' },
  { key: 'dean', fullName: 'Prof. Ifeoma Adeyemi', email: 'dean.test@lasuadvisor.test', staffId: 'TEST/DEAN/001', role: 'dean' },
  { key: 'admin', fullName: 'LASU Test Administrator', email: 'admin.test@lasuadvisor.test', staffId: 'TEST/ADMIN/001', role: 'admin' },
] as const;

export async function POST(request: Request) {
  const expected = process.env.TEST_PROFILE_SEED_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Test profile bootstrap is disabled. Set TEST_PROFILE_SEED_SECRET first.' },
      { status: 503 }
    );
  }
  if (request.headers.get('x-test-profile-secret') !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json(
      { error: 'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.' },
      { status: 503 }
    );
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: department, error: departmentError } = await service
    .from('departments')
    .select('id,faculty_id,name')
    .eq('code', 'CSC')
    .single();
  if (departmentError || !department) {
    return NextResponse.json(
      { error: 'Computer Science department is missing. Apply the Supabase migrations first.' },
      { status: 409 }
    );
  }

  const users = new Map<string, string>();
  let page = 1;
  while (true) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const user of data.users) {
      if (user.email) users.set(user.email.toLowerCase(), user.id);
    }
    if (data.users.length < 1000) break;
    page += 1;
  }

  async function ensureUser(email: string, metadata: Record<string, string>) {
    const key = email.toLowerCase();
    const existing = users.get(key);
    if (existing) {
      // Ensure existing test users remain confirmed with the documented password and metadata
      const { error: updateErr } = await service.auth.admin.updateUserById(existing, {
        password: PASSWORD,
        email_confirm: true,
        user_metadata: metadata,
      });
      if (updateErr) throw new Error(updateErr.message);
      return existing;
    }

    const { data, error } = await service.auth.admin.createUser({
      email: key,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error || !data.user) throw new Error(error?.message ?? `Could not create ${email}`);
    users.set(key, data.user.id);
    return data.user.id;
  }

  try {
    const studentMeta = {
      account_type: 'student',
      full_name: 'Tunde Adewale',
      matric_no: 'CSC/26/0001',
      department: department.name,
      programme: department.name,
      level: '300',
      admission_session: '2024/2025',
      entry_mode: 'utme',
    };
    const studentId = await ensureUser(studentAuthEmail('CSC/26/0001'), studentMeta);

    // Explicitly upsert student profiles + student_profiles so pre-existing auth users are restored too
    const { error: studentProfileErr } = await service.from('profiles').upsert(
      {
        id: studentId,
        full_name: studentMeta.full_name,
        email: null,
        staff_id: null,
        role: 'student',
        department_id: department.id,
        faculty_id: department.faculty_id,
      },
      { onConflict: 'id' }
    );
    if (studentProfileErr) throw new Error(studentProfileErr.message);

    const baseStudentRow = {
      user_id: studentId,
      matric_no: 'CSC/26/0001',
      programme: department.name,
      level: 300,
      admission_session: '2024/2025',
    };
    let { error: studentDetailsErr } = await service
      .from('student_profiles')
      .upsert({ ...baseStudentRow, entry_mode: 'utme' }, { onConflict: 'user_id' });
    if (studentDetailsErr && /entry_mode/i.test(studentDetailsErr.message)) {
      const retry = await service
        .from('student_profiles')
        .upsert(baseStudentRow, { onConflict: 'user_id' });
      studentDetailsErr = retry.error;
    }
    if (studentDetailsErr) throw new Error(studentDetailsErr.message);

    const staffIds: Record<string, string> = {};
    for (const member of STAFF) {
      const id = await ensureUser(member.email, { account_type: 'staff' });
      staffIds[member.key] = id;
      const { error } = await service.from('profiles').upsert(
        {
          id,
          full_name: member.fullName,
          email: member.email,
          staff_id: member.staffId,
          role: member.role,
          department_id: department.id,
          faculty_id: department.faculty_id,
        },
        { onConflict: 'id' }
      );
      if (error) throw new Error(error.message);
    }

    const { data: assignment, error: assignmentLookupError } = await service
      .from('adviser_assignments')
      .select('id')
      .eq('department_id', department.id)
      .eq('programme', department.name)
      .eq('admission_session', '2024/2025')
      .eq('level', 300)
      .is('ends_at', null)
      .maybeSingle();
    if (assignmentLookupError) throw new Error(assignmentLookupError.message);
    if (!assignment) {
      const { error } = await service.from('adviser_assignments').insert({
        lecturer_id: staffIds.lecturer,
        department_id: department.id,
        programme: department.name,
        admission_session: '2024/2025',
        level: 300,
      });
      if (error) throw new Error(error.message);
    }

    return NextResponse.json({
      created: true,
      credentials: {
        student: { identifier: 'CSC/26/0001', password: PASSWORD },
        lecturer: { email: STAFF[0].email, password: PASSWORD },
        hod: { email: STAFF[1].email, password: PASSWORD },
        dean: { email: STAFF[2].email, password: PASSWORD },
        admin: { email: STAFF[3].email, password: PASSWORD },
      },
      ids: { student: studentId, ...staffIds },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Bootstrap failed' },
      { status: 500 }
    );
  }
}
