-- LASU Advisor: Lecturers-Only Cohort Assignments, public.chats Verification, and PostgREST Schema Cache Reload
begin;

-- 1. Guarantee public.chats and public.messages.chat_id exist with complete constraints, indexes, grants & RLS
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  advisor_id uuid not null references public.profiles(id) on delete cascade,
  chat_kind text not null default 'student_advisor' check (chat_kind in ('student_advisor', 'staff')),
  status text not null default 'active' check (status in ('active', 'archived')),
  archived_at timestamptz,
  archived_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (student_id <> advisor_id)
);

alter table public.chats
  add column if not exists chat_kind text not null default 'student_advisor',
  add column if not exists status text not null default 'active',
  add column if not exists archived_at timestamptz,
  add column if not exists archived_reason text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists chats_one_active_per_student_idx
  on public.chats(student_id)
  where status = 'active' and chat_kind = 'student_advisor';

create index if not exists chats_advisor_status_idx
  on public.chats(advisor_id, status, updated_at desc);

create index if not exists chats_student_status_idx
  on public.chats(student_id, status, updated_at desc);

alter table public.messages
  add column if not exists chat_id uuid references public.chats(id) on delete cascade;

create index if not exists messages_chat_created_idx
  on public.messages(chat_id, created_at asc);

alter table public.chats enable row level security;

grant select, insert, update on public.chats to authenticated;
grant select, insert, update on public.messages to authenticated;
grant all on public.chats, public.messages to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chats'
    ) then
      alter publication supabase_realtime add table public.chats;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
      alter publication supabase_realtime add table public.messages;
    end if;
  end if;
end $$;

-- 2. End any legacy non-lecturer active cohort assignments (HODs cannot hold cohort level advising slots)
update public.adviser_assignments aa
set ends_at = coalesce(aa.ends_at, now())
from public.profiles p
where p.id = aa.lecturer_id
  and aa.ends_at is null
  and p.role <> 'lecturer';

update public.student_profiles sp
set assigned_advisor_id = null
from public.profiles p
where p.id = sp.assigned_advisor_id
  and p.role <> 'lecturer';

-- 3. Enforce strict role = 'lecturer' + same-department + max 1 active level at DB trigger & RPC layers
create or replace function public.enforce_same_dept_adviser_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lec_dept uuid;
  v_lec_role public.advisor_role;
begin
  if new.level not in (100, 200, 300, 400) then
    raise exception 'Cohort level must be between 100 and 400 Level';
  end if;

  select department_id, role
  into v_lec_dept, v_lec_role
  from public.profiles
  where id = new.lecturer_id;

  if v_lec_role is null or v_lec_role <> 'lecturer' then
    raise exception 'Only a departmental Lecturer may be assigned as a level cohort advisor';
  end if;

  if v_lec_dept is null or v_lec_dept <> new.department_id then
    raise exception 'Cross-department assignment blocked: lecturer and cohort must belong to the same department';
  end if;

  return new;
end
$$;

create or replace function public.enforce_same_dept_student_advisor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_student_dept uuid;
  v_advisor_dept uuid;
  v_advisor_role public.advisor_role;
begin
  if new.level > 400 then
    new.level := 400;
  end if;

  if new.assigned_advisor_id is null then
    return new;
  end if;

  select department_id into v_student_dept
  from public.profiles
  where id = new.user_id;

  select department_id, role into v_advisor_dept, v_advisor_role
  from public.profiles
  where id = new.assigned_advisor_id;

  if v_advisor_role is null or v_advisor_role <> 'lecturer' then
    raise exception 'Assigned level advisor must hold a Lecturer role';
  end if;

  if v_student_dept is null or v_advisor_dept is null or v_student_dept <> v_advisor_dept then
    raise exception 'Cross-department advisor link blocked: student and level advisor must belong to the same department';
  end if;

  return new;
end
$$;

create or replace function public.assign_cohort_advisor(
  target_level smallint,
  new_advisor_id uuid,
  admission_session text default null,
  reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role public.advisor_role := public.current_role();
  v_dept_id uuid := public.current_department_id();
  v_dept_name text;
  v_advisor_name text;
  v_advisor_dept uuid;
  v_existing_other_level smallint;
  v_same_level_exists boolean := false;
  v_session text;
  v_student record;
  v_new_chat_id uuid;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if v_actor_role <> 'hod' then
    raise exception 'Only a Head of Department may assign or reassign cohort level advisors';
  end if;

  if v_dept_id is null then
    raise exception 'Head of Department must belong to an academic department';
  end if;

  if target_level not in (100, 200, 300, 400) then
    raise exception 'Cohort level must be between 100 and 400 Level';
  end if;

  select name into v_dept_name from public.departments where id = v_dept_id;

  select full_name, department_id
  into v_advisor_name, v_advisor_dept
  from public.profiles
  where id = new_advisor_id and role = 'lecturer';

  if v_advisor_name is null then
    raise exception 'Selected departmental lecturer was not found';
  end if;

  if v_advisor_dept <> v_dept_id then
    raise exception 'HOD can only assign lecturers within their department';
  end if;

  -- Enforce max 1 active level per lecturer
  select level into v_existing_other_level
  from public.adviser_assignments
  where lecturer_id = new_advisor_id
    and ends_at is null
    and (department_id <> v_dept_id or level <> target_level)
  limit 1;

  if v_existing_other_level is not null then
    raise exception '% is already assigned to % Level. Unassign them from % Level first.',
      v_advisor_name, v_existing_other_level, v_existing_other_level;
  end if;

  select exists (
    select 1
    from public.adviser_assignments
    where lecturer_id = new_advisor_id
      and department_id = v_dept_id
      and level = target_level
      and ends_at is null
  ) into v_same_level_exists;

  if v_same_level_exists then
    return jsonb_build_object(
      'ok', true,
      'already_assigned', true,
      'level', target_level,
      'advisor_name', v_advisor_name,
      'reassigned_count', 0
    );
  end if;

  v_session := coalesce(
    nullif(btrim(admission_session), ''),
    (select min(sp.admission_session)
     from public.student_profiles sp
     join public.profiles p on p.id = sp.user_id
     where p.department_id = v_dept_id and p.role = 'student' and sp.level = target_level),
    'ALL'
  );

  update public.adviser_assignments
  set ends_at = now()
  where department_id = v_dept_id
    and level = target_level
    and ends_at is null;

  insert into public.adviser_assignments(
    lecturer_id,
    department_id,
    programme,
    admission_session,
    level
  )
  values (
    new_advisor_id,
    v_dept_id,
    coalesce(v_dept_name, 'Department Cohort'),
    v_session,
    target_level
  );

  for v_student in
    select p.id as student_id
    from public.profiles p
    join public.student_profiles sp on sp.user_id = p.id
    where p.role = 'student'
      and p.department_id = v_dept_id
      and sp.level = target_level
  loop
    v_count := v_count + 1;

    update public.chats
    set status = 'archived',
        archived_at = now(),
        archived_reason = coalesce(nullif(btrim(reason), ''), 'Level cohort advisor reassigned'),
        updated_at = now()
    where student_id = v_student.student_id
      and chat_kind = 'student_advisor'
      and status = 'active'
      and advisor_id <> new_advisor_id;

    select id into v_new_chat_id
    from public.chats
    where student_id = v_student.student_id
      and advisor_id = new_advisor_id
      and chat_kind = 'student_advisor'
      and status = 'active'
    limit 1;

    if v_new_chat_id is null then
      insert into public.chats(student_id, advisor_id, chat_kind, status)
      values (v_student.student_id, new_advisor_id, 'student_advisor', 'active')
      returning id into v_new_chat_id;
    end if;

    update public.student_profiles
    set assigned_advisor_id = new_advisor_id
    where user_id = v_student.student_id;

    insert into public.notifications(user_id, kind, title, body, href, metadata)
    values (
      v_student.student_id,
      'advisor_reassigned',
      'Level advisor updated',
      format('%s has been assigned as the %s Level advisor. Your active chat has been updated.', v_advisor_name, target_level),
      '/dashboard/messages',
      jsonb_build_object('chat_id', v_new_chat_id, 'advisor_id', new_advisor_id, 'level', target_level)
    );
  end loop;

  update public.profiles
  set updated_at = now()
  where id = new_advisor_id
     or id in (
       select p.id
       from public.profiles p
       join public.student_profiles sp on sp.user_id = p.id
       where p.role = 'student' and p.department_id = v_dept_id and sp.level = target_level
     );

  insert into public.notifications(user_id, kind, title, body, href, metadata)
  values (
    new_advisor_id,
    'advisor_reassigned',
    format('%s Level cohort assigned', target_level),
    format('You have been assigned as Level Advisor for %s Level (%s student(s)).', target_level, v_count),
    '/dashboard/messages',
    jsonb_build_object('level', target_level, 'student_count', v_count)
  );

  return jsonb_build_object(
    'ok', true,
    'level', target_level,
    'advisor_name', v_advisor_name,
    'reassigned_count', v_count
  );
end
$$;

-- 4. RPC to trigger PostgREST schema cache reload on demand and force immediate reload now
create or replace function public.reload_pgrst_schema()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_notify('pgrst', 'reload schema');
  return true;
end
$$;

revoke all on function public.reload_pgrst_schema() from public, anon;
grant execute on function public.reload_pgrst_schema() to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
