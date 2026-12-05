-- LASU Advisor: Advising meetings scheduler & classification notification support

begin;

-- 1. Allow 'meeting' kind in notifications
alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('advisor_reassigned', 'message', 'result', 'meeting', 'system'));

-- 2. Advising meetings table between students and assigned level advisors
create table if not exists public.advising_meetings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  advisor_id uuid not null references public.profiles(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 160),
  agenda text,
  meeting_mode text not null default 'in_person' check (meeting_mode in ('in_person', 'virtual')),
  location_or_link text,
  scheduled_for timestamptz not null,
  duration_minutes smallint not null default 30 check (duration_minutes between 15 and 180),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'rescheduled', 'completed', 'cancelled')),
  response_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (student_id <> advisor_id)
);

create index if not exists advising_meetings_student_idx
  on public.advising_meetings(student_id, scheduled_for asc);

create index if not exists advising_meetings_advisor_idx
  on public.advising_meetings(advisor_id, scheduled_for asc);

alter table public.advising_meetings enable row level security;

grant select, insert, update on public.advising_meetings to authenticated;
grant all on public.advising_meetings to service_role;

drop policy if exists "advising meeting participants read" on public.advising_meetings;
create policy "advising meeting participants read"
  on public.advising_meetings
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
    or (public.current_role() = 'hod' and public.is_same_department(student_id))
  );

drop policy if exists "advising meeting participants insert" on public.advising_meetings;
create policy "advising meeting participants insert"
  on public.advising_meetings
  for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and (
      (
        student_id = (select auth.uid())
        and exists (
          select 1
          from public.student_profiles s
          join public.profiles p on p.id = s.user_id
          left join public.adviser_assignments a
            on a.department_id = p.department_id
           and a.programme = s.programme
           and a.admission_session = s.admission_session
           and a.level = s.level
           and a.ends_at is null
          where s.user_id = (select auth.uid())
            and (
              s.assigned_advisor_id = advisor_id
              or (s.assigned_advisor_id is null and a.lecturer_id = advisor_id)
            )
        )
      )
      or advisor_id = (select auth.uid())
      or public.is_admin()
      or (public.current_role() = 'hod' and public.is_same_department(student_id))
    )
  );

drop policy if exists "advising meeting participants update" on public.advising_meetings;
create policy "advising meeting participants update"
  on public.advising_meetings
  for update to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
  )
  with check (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
  );

-- Enable Realtime for advising_meetings
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'advising_meetings'
    ) then
      alter publication supabase_realtime add table public.advising_meetings;
    end if;
  end if;
end $$;

commit;
