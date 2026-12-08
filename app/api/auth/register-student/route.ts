import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { normalizeMatric, studentAuthEmail } from '@/lib/identity';
import { computeDefaultLevel, type EntryMode } from '@/lib/academic';
import { getSupabaseConfig } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

type RegisterStudentPayload = {
  fullName: string;
  matricNo: string;
  department: string;
  entryMode?: EntryMode;
  admissionSession: string;
  level?: string | number;
  password: string;
  securityQuestion?: string;
  securityAnswer?: string;
};

export async function POST(request: Request) {
  const config = getSupabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!config.configured || !serviceKey) {
    return NextResponse.json(
      { error: 'Student registration requires valid Supabase URL and SUPABASE_SERVICE_ROLE_KEY on the server.' },
      { status: 503 }
    );
  }
  const url = config.url;

  let body: RegisterStudentPayload;
  try {
    body = (await request.json()) as RegisterStudentPayload;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const fullName = (body.fullName || '').trim();
  const cleanMatric = normalizeMatric(body.matricNo || '');
  const departmentName = (body.department || '').trim();
  const entryMode: EntryMode = body.entryMode === 'direct_entry' ? 'direct_entry' : 'utme';
  const admissionSession = (body.admissionSession || '').trim();
  const password = body.password || '';
  const securityQuestion = (body.securityQuestion || '').trim();
  const securityAnswer = (body.securityAnswer || '').trim();

  if (fullName.length < 2) {
    return NextResponse.json({ error: 'Please enter your full name.' }, { status: 400 });
  }
  if (cleanMatric.length < 4) {
    return NextResponse.json(
      { error: 'Please enter a valid matriculation or registration number.' },
      { status: 400 }
    );
  }
  if (!/^\d{4}\/\d{4}$/.test(admissionSession)) {
    return NextResponse.json(
      { error: 'Admission session must use YYYY/YYYY format (e.g. 2026/2027).' },
      { status: 400 }
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: 'Password must be at least 8 characters.' },
      { status: 400 }
    );
  }
  if (securityQuestion && securityAnswer.length < 2) {
    return NextResponse.json(
      { error: 'Please provide a security answer (at least 2 characters) for password recovery.' },
      { status: 400 }
    );
  }

  const defaultLevel = Number.parseInt(
    computeDefaultLevel(admissionSession, entryMode),
    10
  );
  const rawLevel = Number.parseInt(String(body.level ?? defaultLevel).replace(/\D+/g, ''), 10);
  let levelNum = Number.isFinite(rawLevel) && [100, 200, 300, 400].includes(rawLevel)
    ? rawLevel
    : defaultLevel;
  if (entryMode === 'direct_entry' && levelNum < 200) {
    levelNum = 200;
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Duplicate matriculation number check across student_profiles and auth.users
  const { data: existingStudent } = await service
    .from('student_profiles')
    .select('user_id')
    .eq('matric_no', cleanMatric)
    .maybeSingle();

  if (existingStudent) {
    return NextResponse.json(
      {
        error: `An account is already registered with matriculation number ${cleanMatric}. Sign in instead or use Forgot Password to recover access.`,
      },
      { status: 409 }
    );
  }

  // 2. Verify department exists
  const { data: dept, error: deptError } = await service
    .from('departments')
    .select('id, faculty_id, name')
    .eq('name', departmentName)
    .maybeSingle();

  if (deptError || !dept) {
    return NextResponse.json(
      { error: `Department "${departmentName}" was not found. Ensure the Supabase seed migration has been applied.` },
      { status: 400 }
    );
  }

  // 3. Create confirmed auth user without creating or modifying any browser auth session
  const authEmail = studentAuthEmail(cleanMatric);
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email: authEmail,
    password,
    email_confirm: true,
    user_metadata: {
      account_type: 'student',
      full_name: fullName,
      matric_no: cleanMatric,
      department: dept.name,
      programme: dept.name,
      level: String(levelNum),
      admission_session: admissionSession,
      entry_mode: entryMode,
      ...(securityQuestion && securityAnswer
        ? { security_question: securityQuestion, security_answer: securityAnswer }
        : {}),
    },
  });

  if (createError || !created.user) {
    if (
      createError &&
      /already registered|already exists|duplicate|unique/i.test(createError.message)
    ) {
      return NextResponse.json(
        {
          error: `An account is already registered with matriculation number ${cleanMatric}. Sign in instead or use Forgot Password.`,
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: createError?.message || 'Unable to create student account.' },
      { status: 400 }
    );
  }

  const userId = created.user.id;

  // 4. Programmatically ensure profiles + student_profiles + recovery row exist
  const { error: profileError } = await service.from('profiles').upsert(
    {
      id: userId,
      full_name: fullName,
      role: 'student',
      email: null,
      staff_id: null,
      department_id: dept.id,
      faculty_id: dept.faculty_id,
    },
    { onConflict: 'id' }
  );

  if (profileError) {
    await service.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: `Could not provision student profile: ${profileError.message}` },
      { status: 500 }
    );
  }

  const baseStudentRow = {
    user_id: userId,
    matric_no: cleanMatric,
    programme: dept.name,
    level: levelNum,
    admission_session: admissionSession,
  };

  let { error: studentError } = await service
    .from('student_profiles')
    .upsert({ ...baseStudentRow, entry_mode: entryMode }, { onConflict: 'user_id' });

  if (studentError && /entry_mode/i.test(studentError.message)) {
    // Graceful fallback if entry_mode column hasn't been added yet
    const retry = await service
      .from('student_profiles')
      .upsert(baseStudentRow, { onConflict: 'user_id' });
    studentError = retry.error;
  }

  if (studentError) {
    await service.auth.admin.deleteUser(userId);
    return NextResponse.json(
      { error: `Could not save student academic details: ${studentError.message}` },
      { status: 500 }
    );
  }

  if (securityQuestion && securityAnswer) {
    await service.rpc('set_user_security_question', {
      target_user_id: userId,
      question: securityQuestion,
      answer: securityAnswer,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      id: userId,
      matricNo: cleanMatric,
      level: levelNum,
      entryMode,
      admissionSession,
    },
    { status: 201 }
  );
}
