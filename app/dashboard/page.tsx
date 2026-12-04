import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Dashboard } from '@/components/dashboard';
import { AppShell } from '@/components/app-shell';
import { Icon } from '@/components/icons';
import type { Profile } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/');

  let { data: baseProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (!baseProfile) {
    // Attempt self-healing for student accounts created without a trigger-synced profile row.
    await supabase.rpc('ensure_student_profile');
    const retry = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    baseProfile = retry.data;
  }

  if (!baseProfile) {
    return (
      <AppShell brandHref="/">
        <main className="page">
          <section className="card panel" style={{ maxWidth: 560, margin: '36px auto' }}>
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="alert" size={20} />
                </div>
                <div>
                  <h1 className="panel-title">Account profile incomplete</h1>
                  <p className="panel-copy">
                    Your authentication session is active, but your institutional profile record has not been provisioned yet.
                  </p>
                </div>
              </div>
            </div>
            <p className="dash-subtitle">
              If you registered as a student, verify your department and latest database migrations are applied. Staff accounts must be provisioned by an administrator.
            </p>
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

  const [deptRes, facultyRes, studentRes] = await Promise.all([
    baseProfile.department_id
      ? supabase
          .from('departments')
          .select('name')
          .eq('id', baseProfile.department_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    baseProfile.faculty_id
      ? supabase
          .from('faculties')
          .select('name')
          .eq('id', baseProfile.faculty_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    baseProfile.role === 'student'
      ? supabase
          .from('student_profiles')
          .select('matric_no, programme, level, admission_session, entry_mode')
          .eq('user_id', user.id)
          .maybeSingle()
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
