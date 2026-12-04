-- LASU Advisor multi-page refactoring migration:
-- 1. Personal access codes on profiles (replaces Directory User ID in UI)
-- 2. Direct assigned_advisor_id link on student_profiles + required_credits
-- 3. Persistent 1-on-1 chats with active/archived lifecycle & single active chat per student
-- 4. In-app notifications for advisor reassignment and portal events
-- 5. Semester/session metadata on result_submissions and advisor reassignment RPC

begin;

-- 1. Access code on profiles (auto-generated 8-char code; never exposes UUID as Directory User ID)
alter table public.profiles
  add column if not exists access_code text;

update public.profiles
set access_code = 'LASU-' || upper(substr(replace(id::text, '-', ''), 1, 6))
where access_code is null;

alter table public.profiles
  alter column access_code set default ('LASU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)));

-- 2. Student profile advisor link + required credits for KPI tracking
alter table public.student_profiles
  add column if not exists assigned_advisor_id uuid references public.profiles(id) on delete set null,
  add column if not exists required_credits smallint not null default 120 check (required_credits between 30 and 240);

-- Backfill assigned_advisor_id from active adviser_assignments where missing
update public.student_profiles sp
set assigned_advisor_id = a.lecturer_id
from public.profiles p
join public.adviser_assignments a
  on a.department_id = p.department_id
where p.id = sp.user_id
  and a.programme = sp.programme
  and a.admission_session = sp.admission_session
  and a.level = sp.level
  and a.ends_at is null
  and sp.assigned_advisor_id is null;

-- 3. Result submission semester/session/level metadata for per-semester breakdowns
alter table public.result_submissions
  add column if not exists session text,
  add column if not exists semester smallint check (semester in (1, 2)),
  add column if not exists level smallint check (level in (100, 200, 300, 400, 500, 600));

-- 4. 1-on-1 Chats table supporting active + archived read-only chats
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

-- Enforce at most ONE active student-advisor chat per student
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

-- 5. In-app notifications table
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'info' check (kind in ('advisor_reassigned', 'message', 'result', 'system')),
  title text not null check (length(btrim(title)) between 1 and 160),
  body text not null check (length(btrim(body)) between 1 and 1000),
  href text,
  read_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications(user_id, created_at desc);

-- 6. RLS & Grants
alter table public.chats enable row level security;
alter table public.notifications enable row level security;

grant select, insert, update on public.chats to authenticated;
grant select, update on public.notifications to authenticated;
grant insert, update on public.messages to authenticated;
grant all on public.chats, public.notifications to service_role;

drop policy if exists "chat participant read" on public.chats;
create policy "chat participant read"
  on public.chats
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
    or (public.current_role() = 'hod' and public.is_same_department(student_id))
  );

drop policy if exists "notification owner read" on public.notifications;
create policy "notification owner read"
  on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "notification owner update" on public.notifications;
create policy "notification owner update"
  on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "message recipient mark read" on public.messages;
create policy "message recipient mark read"
  on public.messages
  for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

-- 7. Regenerate / rotate personal access code RPC
create or replace function public.regenerate_access_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  next_code text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  next_code := 'LASU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  update public.profiles
  set access_code = next_code,
      updated_at = now()
  where id = auth.uid();

  return next_code;
end
$$;

-- 8. Advisor reassignment RPC (archives existing chat, opens new chat, notifies both parties, updates profiles)
create or replace function public.reassign_student_advisor(
  target_student_id uuid,
  new_advisor_id uuid,
  reason text default 'Level advisor reassigned by Head of Department'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role public.advisor_role := public.current_role();
  v_student_name text;
  v_advisor_name text;
  v_student_dept uuid;
  v_advisor_dept uuid;
  v_new_chat_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if v_actor_role not in ('hod', 'admin') then
    raise exception 'Only a Head of Department or Administrator may reassign level advisors';
  end if;

  select full_name, department_id
  into v_student_name, v_student_dept
  from public.profiles
  where id = target_student_id and role = 'student';

  if v_student_name is null then
    raise exception 'Target student not found';
  end if;

  select full_name, department_id
  into v_advisor_name, v_advisor_dept
  from public.profiles
  where id = new_advisor_id and role in ('lecturer', 'hod');

  if v_advisor_name is null then
    raise exception 'Target level advisor not found';
  end if;

  if v_actor_role = 'hod' and (v_student_dept <> public.current_department_id() or v_advisor_dept <> public.current_department_id()) then
    raise exception 'HOD can only reassign students and advisors within their department';
  end if;

  -- Archive existing active chat(s) for this student
  update public.chats
  set status = 'archived',
      archived_at = now(),
      archived_reason = coalesce(nullif(btrim(reason), ''), 'Level advisor reassigned'),
      updated_at = now()
  where student_id = target_student_id
    and status = 'active';

  -- Update student's assigned advisor & touch advisor profile timestamp
  update public.student_profiles
  set assigned_advisor_id = new_advisor_id
  where user_id = target_student_id;

  update public.profiles
  set updated_at = now()
  where id in (target_student_id, new_advisor_id);

  -- Create a new active chat between student and new advisor
  insert into public.chats(student_id, advisor_id, status)
  values (target_student_id, new_advisor_id, 'active')
  returning id into v_new_chat_id;

  -- Send in-app notifications to both student and new advisor
  insert into public.notifications(user_id, kind, title, body, href, metadata)
  values
    (
      target_student_id,
      'advisor_reassigned',
      'Level advisor updated',
      format('%s has been assigned as your new level advisor. Your previous conversation has been archived in read-only mode.', v_advisor_name),
      '/dashboard/messages',
      jsonb_build_object('chat_id', v_new_chat_id, 'advisor_id', new_advisor_id)
    ),
    (
      new_advisor_id,
      'advisor_reassigned',
      'New advisee assigned',
      format('%s has been assigned to you for academic advising. A direct chat thread is now active.', v_student_name),
      '/dashboard/messages',
      jsonb_build_object('chat_id', v_new_chat_id, 'student_id', target_student_id)
    );

  insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
  values (
    v_actor,
    'advisor_reassigned',
    'student_profile',
    target_student_id::text,
    jsonb_build_object('new_advisor_id', new_advisor_id, 'chat_id', v_new_chat_id, 'reason', reason)
  );

  return v_new_chat_id;
end
$$;

-- Update is_assigned_adviser to recognize both explicit student_profiles.assigned_advisor_id and active cohort assignments
create or replace function public.is_assigned_adviser(target_student uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.student_profiles s
    join public.profiles p on p.id = s.user_id
    left join public.adviser_assignments a
      on a.department_id = p.department_id
     and a.programme = s.programme
     and a.admission_session = s.admission_session
     and a.level = s.level
     and a.ends_at is null
    where s.user_id = target_student
      and (
        s.assigned_advisor_id = (select auth.uid())
        or (s.assigned_advisor_id is null and a.lecturer_id = (select auth.uid()))
      )
  )
$$;

revoke all on function public.regenerate_access_code() from public, anon;
grant execute on function public.regenerate_access_code() to authenticated;

revoke all on function public.reassign_student_advisor(uuid, uuid, text) from public, anon;
grant execute on function public.reassign_student_advisor(uuid, uuid, text) to authenticated;

-- 9. Enable Realtime for chats and notifications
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
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end $$;

commit;
