-- PRD Workflows: Student Complaints, Adviser Remarks & Interventions, and Scoped RLS
begin;

-- 1. Student Complaints & Status Tracking
create table if not exists public.student_complaints (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  department_id uuid references public.departments(id) on delete set null,
  advisor_id uuid references public.profiles(id) on delete set null,
  category text not null check (
    category in (
      'academic_grading',
      'missing_result',
      'course_registration',
      'adviser_reassignment',
      'welfare_general'
    )
  ),
  subject text not null,
  description text not null,
  semester_label text,
  course_code text,
  status text not null default 'open' check (
    status in ('open', 'in_review', 'resolved', 'closed')
  ),
  resolution_note text,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_complaints_student_idx
  on public.student_complaints(student_id, created_at desc);

create index if not exists student_complaints_dept_status_idx
  on public.student_complaints(department_id, status, created_at desc);

alter table public.student_complaints enable row level security;
grant select, insert, update on public.student_complaints to authenticated;
grant all on public.student_complaints to service_role;

drop policy if exists "complaints scoped read" on public.student_complaints;
create policy "complaints scoped read"
  on public.student_complaints
  for select to authenticated
  using (
    public.current_role() <> 'admin'
    and (
      student_id = (select auth.uid())
      or public.can_view_student(student_id)
    )
  );

drop policy if exists "complaints student create" on public.student_complaints;
create policy "complaints student create"
  on public.student_complaints
  for insert to authenticated
  with check (
    student_id = (select auth.uid())
    and public.current_role() = 'student'
  );

drop policy if exists "complaints staff update" on public.student_complaints;
create policy "complaints staff update"
  on public.student_complaints
  for update to authenticated
  using (
    public.current_role() in ('lecturer', 'hod', 'dean')
    and public.can_view_student(student_id)
  )
  with check (
    public.current_role() in ('lecturer', 'hod', 'dean')
    and public.can_view_student(student_id)
  );

-- 2. Adviser Academic Remarks & Recommended Interventions
create table if not exists public.adviser_remarks (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  intervention_type text not null check (
    intervention_type in (
      'carryover_retake',
      'recovery_meeting',
      'workload_adjustment',
      'missing_result_follow_up',
      'commendation',
      'general_guidance'
    )
  ),
  remark text not null,
  session text,
  semester smallint check (semester is null or semester in (1, 2)),
  created_at timestamptz not null default now()
);

create index if not exists adviser_remarks_student_idx
  on public.adviser_remarks(student_id, created_at desc);

alter table public.adviser_remarks enable row level security;
grant select, insert on public.adviser_remarks to authenticated;
grant all on public.adviser_remarks to service_role;

drop policy if exists "adviser remarks scoped read" on public.adviser_remarks;
create policy "adviser remarks scoped read"
  on public.adviser_remarks
  for select to authenticated
  using (
    public.current_role() <> 'admin'
    and (
      student_id = (select auth.uid())
      or public.can_view_student(student_id)
    )
  );

drop policy if exists "adviser remarks staff write" on public.adviser_remarks;
create policy "adviser remarks staff write"
  on public.adviser_remarks
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.current_role() in ('lecturer', 'hod', 'dean')
    and public.can_view_student(student_id)
  );

commit;
