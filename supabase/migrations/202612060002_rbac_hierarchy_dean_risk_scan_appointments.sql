-- LASU Advisor RBAC, Department Class Cohorts, Dean Risk Oversight, Result Scan Logs & Bulk Appointments
begin;

-- 1. Department + Level Class Cohorts (100L–500L)
create table if not exists public.department_classes (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete cascade,
  level smallint not null check (level in (100, 200, 300, 400, 500, 600)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (department_id, level)
);

create index if not exists department_classes_dept_idx
  on public.department_classes(department_id, level);

alter table public.department_classes enable row level security;
grant select on public.department_classes to authenticated;
grant all on public.department_classes to service_role;

drop policy if exists "department classes read" on public.department_classes;
create policy "department classes read"
  on public.department_classes
  for select to authenticated
  using (true);

drop policy if exists "department classes admin write" on public.department_classes;
create policy "department classes admin write"
  on public.department_classes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Seed 100L–500L for every existing department
insert into public.department_classes (department_id, level, is_active)
select d.id, lvl.level, true
from public.departments d
cross join (values (100::smallint), (200::smallint), (300::smallint), (400::smallint), (500::smallint)) as lvl(level)
on conflict (department_id, level) do nothing;

-- Auto-seed 100L–500L when a new department is created
create or replace function public.seed_department_classes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.department_classes (department_id, level, is_active)
  values
    (new.id, 100, true),
    (new.id, 200, true),
    (new.id, 300, true),
    (new.id, 400, true),
    (new.id, 500, true)
  on conflict (department_id, level) do nothing;
  return new;
end
$$;

drop trigger if exists on_department_created_seed_classes on public.departments;
create trigger on_department_created_seed_classes
  after insert on public.departments
  for each row execute procedure public.seed_department_classes();

-- 2. Allow Faculty Deans to read adviser_assignments within their faculty
drop policy if exists "assignment scope read" on public.adviser_assignments;
create policy "assignment scope read"
  on public.adviser_assignments
  for select to authenticated
  using (
    lecturer_id = (select auth.uid())
    or (public.current_role() = 'hod' and department_id = public.current_department_id())
    or (
      public.current_role() = 'dean'
      and exists (
        select 1
        from public.departments d
        where d.id = adviser_assignments.department_id
          and d.faculty_id = public.current_faculty_id()
      )
    )
    or public.is_admin()
  );

-- 3. Result Scan Logs & Academic Fault Tracking
create table if not exists public.result_scans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  submission_id uuid references public.result_submissions(id) on delete set null,
  document_name text not null,
  extracted_matric_no text not null default '',
  matric_matched boolean not null default false,
  validation_status text not null check (validation_status in ('verified', 'matric_mismatch', 'fault_detected', 'invalid')),
  computed_gpa numeric(4,2),
  fault_flags jsonb not null default '[]'::jsonb,
  anomalies text[] not null default '{}'::text[],
  notifications_dispatched boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists result_scans_student_created_idx
  on public.result_scans(student_id, created_at desc);

alter table public.result_scans enable row level security;
grant select, insert on public.result_scans to authenticated;
grant all on public.result_scans to service_role;

drop policy if exists "result scans scoped read" on public.result_scans;
create policy "result scans scoped read"
  on public.result_scans
  for select to authenticated
  using (public.can_view_student(student_id));

drop policy if exists "result scans student insert" on public.result_scans;
create policy "result scans student insert"
  on public.result_scans
  for insert to authenticated
  with check (student_id = (select auth.uid()) and public.current_role() = 'student');

-- 4. Appointments / Advising Meetings: Individual & Bulk Department/Cohort Support + Student Read-Only Lockout
alter table public.advising_meetings
  add column if not exists target_type text not null default 'individual' check (target_type in ('individual', 'department')),
  add column if not exists department_id uuid references public.departments(id) on delete set null,
  add column if not exists target_level smallint check (target_level is null or target_level in (100, 200, 300, 400, 500, 600)),
  add column if not exists batch_id uuid;

create index if not exists advising_meetings_batch_idx
  on public.advising_meetings(batch_id)
  where batch_id is not null;

create index if not exists advising_meetings_dept_level_idx
  on public.advising_meetings(department_id, target_level)
  where department_id is not null;

drop policy if exists "advising meeting participants read" on public.advising_meetings;
create policy "advising meeting participants read"
  on public.advising_meetings
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or requested_by = (select auth.uid())
    or (public.current_role() = 'hod' and public.is_same_department(student_id))
    or (
      public.current_role() = 'dean'
      and exists (
        select 1
        from public.profiles st
        where st.id = advising_meetings.student_id
          and st.faculty_id = public.current_faculty_id()
      )
    )
  );

-- Strictly block students and admins from creating appointments
drop policy if exists "advising meeting participants insert" on public.advising_meetings;
create policy "advising meeting participants insert"
  on public.advising_meetings
  for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and public.current_role() in ('lecturer', 'hod', 'dean')
    and (
      (public.current_role() = 'lecturer' and public.is_same_department(student_id))
      or (public.current_role() = 'hod' and public.is_same_department(student_id))
      or (
        public.current_role() = 'dean'
        and exists (
          select 1
          from public.profiles st
          where st.id = advising_meetings.student_id
            and st.faculty_id = public.current_faculty_id()
        )
      )
    )
  );

-- Students are strictly read-only on appointments; only scoped academic staff can update status/schedule
drop policy if exists "advising meeting participants update" on public.advising_meetings;
create policy "advising meeting participants update"
  on public.advising_meetings
  for update to authenticated
  using (
    public.current_role() in ('lecturer', 'hod', 'dean')
    and (
      advisor_id = (select auth.uid())
      or requested_by = (select auth.uid())
      or (public.current_role() = 'hod' and public.is_same_department(student_id))
      or (
        public.current_role() = 'dean'
        and exists (
          select 1
          from public.profiles st
          where st.id = advising_meetings.student_id
            and st.faculty_id = public.current_faculty_id()
        )
      )
    )
  )
  with check (
    public.current_role() in ('lecturer', 'hod', 'dean')
  );

commit;
