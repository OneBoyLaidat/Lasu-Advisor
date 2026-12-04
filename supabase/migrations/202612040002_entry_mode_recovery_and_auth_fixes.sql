-- LASU Advisor migration: Direct Entry (DE), duplicate matric check,
-- student profile sync safety, and non-email password recovery.
begin;

create extension if not exists pgcrypto with schema extensions;

-- 0. Ensure schema & table privileges are explicitly granted for PostgREST / SSR
grant usage on schema public to anon, authenticated, service_role;
grant select on public.faculties, public.departments, public.academic_terms, public.courses, public.curriculum_courses
  to anon, authenticated, service_role;
grant select on public.profiles, public.student_profiles, public.adviser_assignments, public.result_submissions, public.result_courses, public.messages, public.audit_events
  to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- 0. Fix infinite RLS recursion on public.profiles ("profile scoped read")
create or replace function public.current_faculty_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select faculty_id from public.profiles where id = (select auth.uid())
$$;

create or replace function public.current_department_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select department_id from public.profiles where id = (select auth.uid())
$$;

revoke all on function public.current_faculty_id(), public.current_department_id() from public, anon;
grant execute on function public.current_faculty_id(), public.current_department_id() to authenticated;

drop policy if exists "profile scoped read" on public.profiles;
create policy "profile scoped read"
  on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or (role = 'student' and public.can_view_student(id))
    or (public.current_role() = 'hod' and public.is_same_department(id))
    or (public.current_role() = 'dean' and faculty_id = public.current_faculty_id())
  );

drop policy if exists "assignment scope read" on public.adviser_assignments;
create policy "assignment scope read"
  on public.adviser_assignments
  for select to authenticated
  using (
    lecturer_id = (select auth.uid())
    or (public.current_role() = 'hod' and department_id = public.current_department_id())
    or public.is_admin()
  );

-- 1. Direct Entry (DE) vs UTME entry mode tracking on student_profiles
alter table public.student_profiles
  add column if not exists entry_mode text not null default 'utme'
  check (entry_mode in ('utme', 'direct_entry'));

-- 2. Private security-question recovery hashes (never directly readable by clients)
create table if not exists public.account_recovery (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  security_question text not null check (length(btrim(security_question)) between 5 and 240),
  security_answer_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.account_recovery enable row level security;

-- 3. Admin-assisted password reset queue (for staff or legacy students without a security question)
create table if not exists public.password_reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  account_type text not null check (account_type in ('student', 'staff')),
  identifier text not null check (length(btrim(identifier)) between 3 and 160),
  note text,
  status text not null default 'pending' check (status in ('pending', 'completed', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz
);

create index if not exists password_reset_requests_status_idx
  on public.password_reset_requests(status, created_at desc);

alter table public.password_reset_requests enable row level security;

grant select, update on public.password_reset_requests to authenticated;

drop policy if exists "admin reset request read" on public.password_reset_requests;
create policy "admin reset request read"
  on public.password_reset_requests
  for select to authenticated
  using (public.is_admin());

drop policy if exists "admin reset request update" on public.password_reset_requests;
create policy "admin reset request update"
  on public.password_reset_requests
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Update student profile creation trigger to support entry_mode (DE starts at >=200)
--    and optionally store hashed recovery security answer at registration.
create or replace function public.create_student_profile()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  dept uuid;
  v_entry_mode text;
  v_raw_level text;
  v_level smallint;
  v_matric text;
  v_question text;
  v_answer text;
begin
  if coalesce(new.raw_user_meta_data->>'account_type', '') <> 'student' then
    return new;
  end if;

  select id into dept
  from public.departments
  where name = new.raw_user_meta_data->>'department';

  if dept is null then
    raise exception 'Unknown department';
  end if;

  v_matric := upper(regexp_replace(btrim(coalesce(new.raw_user_meta_data->>'matric_no', '')), '[[:space:]]+', '', 'g'));
  if v_matric = '' then
    raise exception 'Matriculation or registration number is required';
  end if;

  v_entry_mode := lower(coalesce(nullif(btrim(new.raw_user_meta_data->>'entry_mode'), ''), 'utme'));
  if v_entry_mode not in ('utme', 'direct_entry') then
    v_entry_mode := 'utme';
  end if;

  v_raw_level := regexp_replace(coalesce(new.raw_user_meta_data->>'level', ''), '[^0-9]', '', 'g');
  v_level := coalesce(nullif(v_raw_level, '')::smallint, case when v_entry_mode = 'direct_entry' then 200 else 100 end);
  if v_entry_mode = 'direct_entry' and v_level < 200 then
    v_level := 200;
  end if;

  insert into public.profiles(id, full_name, role, department_id, faculty_id)
  select new.id, btrim(new.raw_user_meta_data->>'full_name'), 'student', d.id, d.faculty_id
  from public.departments d
  where d.id = dept
  on conflict (id) do nothing;

  insert into public.student_profiles(user_id, matric_no, programme, level, admission_session, entry_mode)
  values (
    new.id,
    v_matric,
    coalesce(nullif(btrim(new.raw_user_meta_data->>'programme'), ''), new.raw_user_meta_data->>'department'),
    v_level,
    new.raw_user_meta_data->>'admission_session',
    v_entry_mode
  )
  on conflict (user_id) do nothing;

  v_question := btrim(coalesce(new.raw_user_meta_data->>'security_question', ''));
  v_answer := lower(btrim(coalesce(new.raw_user_meta_data->>'security_answer', '')));
  if length(v_question) >= 5 and length(v_answer) >= 2 then
    insert into public.account_recovery(user_id, security_question, security_answer_hash)
    values (new.id, v_question, extensions.crypt(v_answer, extensions.gen_salt('bf')))
    on conflict (user_id) do update
      set security_question = excluded.security_question,
          security_answer_hash = excluded.security_answer_hash,
          updated_at = now();
  end if;

  return new;
end
$$;

-- 5. Duplicate matriculation / registration number pre-check
create or replace function public.check_matric_available(target_matric text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  clean text;
begin
  clean := upper(regexp_replace(btrim(coalesce(target_matric, '')), '[[:space:]]+', '', 'g'));
  if clean = '' then
    return false;
  end if;

  if exists(select 1 from public.student_profiles where matric_no = clean) then
    return false;
  end if;

  if exists(
    select 1
    from auth.users u
    where upper(regexp_replace(btrim(coalesce(u.raw_user_meta_data->>'matric_no', '')), '[[:space:]]+', '', 'g')) = clean
  ) then
    return false;
  end if;

  return true;
end
$$;

-- 6. Self-healing profile sync for authenticated students if profile row was missing
create or replace function public.ensure_student_profile()
returns boolean
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  u auth.users%rowtype;
  dept uuid;
  v_entry_mode text;
  v_raw_level text;
  v_level smallint;
  v_matric text;
begin
  if auth.uid() is null then
    return false;
  end if;

  if exists(select 1 from public.profiles where id = auth.uid()) then
    return true;
  end if;

  select * into u from auth.users where id = auth.uid();
  if not found or coalesce(u.raw_user_meta_data->>'account_type', '') <> 'student' then
    return false;
  end if;

  select id into dept
  from public.departments
  where name = u.raw_user_meta_data->>'department';
  if dept is null then
    return false;
  end if;

  v_matric := upper(regexp_replace(btrim(coalesce(u.raw_user_meta_data->>'matric_no', '')), '[[:space:]]+', '', 'g'));
  if v_matric = '' then
    return false;
  end if;

  v_entry_mode := lower(coalesce(nullif(btrim(u.raw_user_meta_data->>'entry_mode'), ''), 'utme'));
  if v_entry_mode not in ('utme', 'direct_entry') then
    v_entry_mode := 'utme';
  end if;

  v_raw_level := regexp_replace(coalesce(u.raw_user_meta_data->>'level', ''), '[^0-9]', '', 'g');
  v_level := coalesce(nullif(v_raw_level, '')::smallint, case when v_entry_mode = 'direct_entry' then 200 else 100 end);
  if v_entry_mode = 'direct_entry' and v_level < 200 then
    v_level := 200;
  end if;

  insert into public.profiles(id, full_name, role, department_id, faculty_id)
  select u.id, btrim(u.raw_user_meta_data->>'full_name'), 'student', d.id, d.faculty_id
  from public.departments d
  where d.id = dept
  on conflict (id) do nothing;

  insert into public.student_profiles(user_id, matric_no, programme, level, admission_session, entry_mode)
  values (
    u.id,
    v_matric,
    coalesce(nullif(btrim(u.raw_user_meta_data->>'programme'), ''), u.raw_user_meta_data->>'department'),
    v_level,
    coalesce(nullif(btrim(u.raw_user_meta_data->>'admission_session'), ''), '2026/2027'),
    v_entry_mode
  )
  on conflict (user_id) do nothing;

  return true;
end
$$;

-- 7. Authenticated user can set or update their recovery question & answer
create or replace function public.set_security_question(question text, answer text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  q text := btrim(coalesce(question, ''));
  a text := lower(btrim(coalesce(answer, '')));
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if length(q) < 5 or length(q) > 240 then
    raise exception 'Security question must be between 5 and 240 characters';
  end if;
  if length(a) < 2 then
    raise exception 'Security answer must be at least 2 characters';
  end if;

  insert into public.account_recovery(user_id, security_question, security_answer_hash, updated_at)
  values (auth.uid(), q, extensions.crypt(a, extensions.gen_salt('bf')), now())
  on conflict (user_id) do update
    set security_question = excluded.security_question,
        security_answer_hash = excluded.security_answer_hash,
        updated_at = now();
end
$$;

-- 8. Server-only (service_role) recovery lookup, verification, and reset request helpers
create or replace function public.lookup_recovery_account(target_account_type text, target_identifier text)
returns table(user_id uuid, has_question boolean, security_question text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  clean_matric text;
  clean_email text;
  found_id uuid;
begin
  if target_account_type = 'student' then
    clean_matric := upper(regexp_replace(btrim(coalesce(target_identifier, '')), '[[:space:]]+', '', 'g'));
    select sp.user_id into found_id
    from public.student_profiles sp
    where sp.matric_no = clean_matric
    limit 1;
  else
    clean_email := lower(btrim(coalesce(target_identifier, '')));
    select p.id into found_id
    from public.profiles p
    where lower(p.email) = clean_email
       or upper(p.staff_id) = upper(btrim(coalesce(target_identifier, '')))
    limit 1;
  end if;

  if found_id is null then
    return;
  end if;

  return query
  select found_id, (ar.user_id is not null), ar.security_question
  from (select found_id as id) u
  left join public.account_recovery ar on ar.user_id = u.id;
end
$$;

create or replace function public.verify_recovery_answer(target_user_id uuid, candidate_answer text)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select exists(
    select 1
    from public.account_recovery ar
    where ar.user_id = target_user_id
      and extensions.crypt(lower(btrim(coalesce(candidate_answer, ''))), ar.security_answer_hash) = ar.security_answer_hash
  );
$$;

create or replace function public.set_user_security_question(
  target_user_id uuid,
  question text,
  answer text
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  q text := btrim(coalesce(question, ''));
  a text := lower(btrim(coalesce(answer, '')));
begin
  if target_user_id is null then
    raise exception 'User ID is required';
  end if;
  if length(q) < 5 or length(q) > 240 then
    raise exception 'Security question must be between 5 and 240 characters';
  end if;
  if length(a) < 2 then
    raise exception 'Security answer must be at least 2 characters';
  end if;

  insert into public.account_recovery(user_id, security_question, security_answer_hash, updated_at)
  values (target_user_id, q, extensions.crypt(a, extensions.gen_salt('bf')), now())
  on conflict (user_id) do update
    set security_question = excluded.security_question,
        security_answer_hash = excluded.security_answer_hash,
        updated_at = now();
end
$$;

revoke all on function public.check_matric_available(text) from public;
grant execute on function public.check_matric_available(text) to anon, authenticated;

revoke all on function public.ensure_student_profile() from public, anon;
grant execute on function public.ensure_student_profile() to authenticated;

revoke all on function public.set_security_question(text, text) from public, anon;
grant execute on function public.set_security_question(text, text) to authenticated;

revoke all on function public.set_user_security_question(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_user_security_question(uuid, text, text) to service_role;

revoke all on function public.lookup_recovery_account(text, text) from public, anon, authenticated;
grant execute on function public.lookup_recovery_account(text, text) to service_role;

revoke all on function public.verify_recovery_answer(uuid, text) from public, anon, authenticated;
grant execute on function public.verify_recovery_answer(uuid, text) to service_role;

-- 9. Enable Realtime replication for public.messages
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
     ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

commit;
