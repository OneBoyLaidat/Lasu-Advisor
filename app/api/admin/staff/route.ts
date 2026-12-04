import { NextResponse } from 'next/server';
import { createClient as createUserClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';

type Payload = { fullName: string; email: string; password: string; staffId: string; role: 'lecturer'|'hod'|'dean'|'admin'; departmentId?: string; facultyId?: string };
export async function POST(request: Request) {
  const actor = await createUserClient(); const { data: { user } } = await actor.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  const { data: profile } = await actor.from('profiles').select('role').eq('id', user.id).single();
  if (profile?.role !== 'admin') return NextResponse.json({ error: 'Administrator access required' }, { status: 403 });
  const payload = await request.json() as Payload;
  if (!payload.fullName?.trim() || !payload.email?.trim() || !payload.staffId?.trim() || payload.password.length < 12) return NextResponse.json({ error: 'Name, email, staff ID and a 12-character password are required.' }, { status: 400 });
  const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await service.auth.admin.createUser({ email: payload.email.trim().toLowerCase(), password: payload.password, email_confirm: true, user_metadata: { account_type: 'staff' } });
  if (error || !data.user) return NextResponse.json({ error: error?.message ?? 'Could not create account' }, { status: 400 });
  const { error: insertError } = await service.from('profiles').insert({ id: data.user.id, full_name: payload.fullName.trim(), email: payload.email.trim().toLowerCase(), staff_id: payload.staffId.trim().toUpperCase(), role: payload.role, department_id: payload.departmentId ?? null, faculty_id: payload.facultyId ?? null });
  if (insertError) { await service.auth.admin.deleteUser(data.user.id); return NextResponse.json({ error: insertError.message }, { status: 400 }); }
  return NextResponse.json({ id: data.user.id }, { status: 201 });
}
