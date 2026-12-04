import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Dashboard } from '@/components/dashboard';
import type { Profile } from '@/lib/types';

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/');

  const { data: baseProfile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();
  if (!baseProfile) redirect('/');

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
          .select('matric_no, programme, level, admission_session')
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
  };

  return <Dashboard profile={profile} />;
}
