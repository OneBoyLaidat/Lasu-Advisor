import { redirect } from 'next/navigation';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { normalizeMatric } from '@/lib/identity';
import { Dashboard } from '@/components/dashboard';
import { AppShell } from '@/components/app-shell';
import { Icon } from '@/components/icons';
import type { Database } from '@/lib/database.types';
import type { Profile } from '@/lib/types';

export const dynamic = 'force-dynamic';

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createAdminClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/');

  let { data: baseProfile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!baseProfile) {
    // Attempt self-healing RPC for student accounts missing a profile row.
    await supabase.rpc('ensure_student_profile');
    const retry = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    baseProfile = retry.data;
    if (retry.error) profileError = retry.error;
  }

  const service = getServiceClient();

  if (!baseProfile && service) {
    // Server-side fallback for verified user.id (recovers from profiles RLS recursion 42P17
    // if migration 0002 has not been applied yet, or provisions missing student metadata).
    const serviceRead = await service
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    baseProfile = serviceRead.data;

    if (!baseProfile) {
      const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
      const isStudent =
        meta.account_type === 'student' || typeof meta.matric_no === 'string';
      if (isStudent && typeof meta.matric_no === 'string') {
        const deptName =
          typeof meta.department === 'string' && meta.department.trim()
            ? meta.department.trim()
            : 'Computer Science';
        const { data: dept } = await service
          .from('departments')
          .select('id, faculty_id, name')
          .eq('name', deptName)
          .maybeSingle();

        if (dept) {
          const fullName =
            typeof meta.full_name === 'string' && meta.full_name.trim().length >= 2
              ? meta.full_name.trim()
              : 'LASU Student';
          await service.from('profiles').upsert(
            {
              id: user.id,
              full_name: fullName,
              role: 'student',
              email: null,
              staff_id: null,
              department_id: dept.id,
              faculty_id: dept.faculty_id,
            },
            { onConflict: 'id' }
          );

          const entryMode =
            meta.entry_mode === 'direct_entry' ? 'direct_entry' : 'utme';
          const rawDigits = String(meta.level ?? '').replace(/\D+/g, '');
          let levelNum = rawDigits
            ? Number.parseInt(rawDigits, 10)
            : entryMode === 'direct_entry'
              ? 200
              : 100;
          if (entryMode === 'direct_entry' && levelNum < 200) levelNum = 200;

          const studentPayload = {
            user_id: user.id,
            matric_no: normalizeMatric(meta.matric_no),
            programme:
              typeof meta.programme === 'string' && meta.programme.trim()
                ? meta.programme.trim()
                : dept.name,
            level: levelNum,
            admission_session:
              typeof meta.admission_session === 'string' &&
              /^\d{4}\/\d{4}$/.test(meta.admission_session)
                ? meta.admission_session
                : '2026/2027',
          };

          const { error: spErr } = await service
            .from('student_profiles')
            .upsert({ ...studentPayload, entry_mode: entryMode }, { onConflict: 'user_id' });
          if (spErr) {
            // Fallback if entry_mode column does not exist before migration 0002.
            await service
              .from('student_profiles')
              .upsert(studentPayload as never, { onConflict: 'user_id' });
          }

          const reloaded = await service
            .from('profiles')
            .select('*')
            .eq('id', user.id)
            .maybeSingle();
          baseProfile = reloaded.data;
        }
      }
    }
  }

  if (!baseProfile) {
    return (
      <AppShell brandHref="/">
        <main className="page">
          <section
            className="card panel"
            style={{ maxWidth: 580, margin: '36px auto' }}
          >
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="alert" size={20} />
                </div>
                <div>
                  <h1 className="panel-title">Account profile incomplete</h1>
                  <p className="panel-copy">
                    Your authentication session is active, but your institutional
                    profile record could not be loaded.
                  </p>
                </div>
              </div>
            </div>
            <p className="dash-subtitle">
              Apply the latest Supabase migrations (which resolve the{' '}
              <code>profiles</code> RLS policy recursion) and verify that your
              account exists in <code>public.profiles</code>.
            </p>
            {profileError?.message ? (
              <div className="notice error" role="alert">
                <Icon name="alert" size={16} />
                <span>Database diagnostic: {profileError.message}</span>
              </div>
            ) : null}
            <div className="card-actions">
              <form action="/api/auth/signout" method="post">
                <button type="submit" className="primary-button">
                  <Icon name="logout" size={16} />
                  <span>Sign out and return to login</span>
                </button>
              </form>
            </div>
          </section>
        </main>
      </AppShell>
    );
  }

  const reader = service ?? supabase;

  const [deptRes, facultyRes, studentRes] = await Promise.all([
    baseProfile.department_id
      ? reader
          .from('departments')
          .select('name')
          .eq('id', baseProfile.department_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    baseProfile.faculty_id
      ? reader
          .from('faculties')
          .select('name')
          .eq('id', baseProfile.faculty_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    baseProfile.role === 'student'
      ? (async () => {
          const full = await reader
            .from('student_profiles')
            .select('matric_no, programme, level, admission_session, entry_mode')
            .eq('user_id', user.id)
            .maybeSingle();
          if (!full.error) return full;
          // Graceful fallback if migration 0002 (entry_mode column) has not been applied yet.
          const legacy = await reader
            .from('student_profiles')
            .select('matric_no, programme, level, admission_session')
            .eq('user_id', user.id)
            .maybeSingle();
          return {
            data: legacy.data
              ? { ...legacy.data, entry_mode: 'utme' as const }
              : null,
          };
        })()
      : Promise.resolve({ data: null }),
  ]);

  const profile: Profile = {
    id: baseProfile.id,
    full_name: baseProfile.full_name,
    role: baseProfile.role,
    email: baseProfile.email,
    department: deptRes.data?.name ?? null,
    faculty: facultyRes.data?.name ?? null,
    matric_no: studentRes.data?.matric_no ?? null,
    staff_id: baseProfile.staff_id,
    level: studentRes.data?.level ? `${studentRes.data.level} Level` : null,
    admission_session: studentRes.data?.admission_session ?? null,
    entry_mode: studentRes.data?.entry_mode ?? null,
  };

  return <Dashboard profile={profile} />;
}
