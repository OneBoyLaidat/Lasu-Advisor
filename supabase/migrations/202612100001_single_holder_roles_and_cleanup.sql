-- LASU Advisor: Single-Holder Cardinality Rules (1 HOD/department, 1 Dean/faculty, 1 Admin portal-wide)
-- and consistent cleanup for Dean/Admin department links and non-lecturer advising chats.
begin;

-- 1. Normalize department_id = null for existing Deans and Admins
update public.profiles
set department_id = null
where role in ('dean', 'admin')
  and department_id is not null;

-- 2. Deduplicate any legacy duplicate HODs per department (keep latest updated/created, demote extras to lecturer)
with ranked_hods as (
  select
    id,
    row_number() over (
      partition by department_id
      order by updated_at desc nulls last, created_at desc nulls last, id desc
    ) as rn
  from public.profiles
  where role = 'hod'
    and department_id is not null
)
update public.profiles p
set role = 'lecturer',
    updated_at = now()
from ranked_hods r
where p.id = r.id
  and r.rn > 1;

-- 3. Deduplicate any legacy duplicate Deans per faculty (keep latest updated/created, demote extras to lecturer in first faculty dept)
with ranked_deans as (
  select
    p.id,
    p.faculty_id,
    row_number() over (
      partition by p.faculty_id
      order by p.updated_at desc nulls last, p.created_at desc nulls last, p.id desc
    ) as rn
  from public.profiles p
  where p.role = 'dean'
    and p.faculty_id is not null
)
update public.profiles p
set role = 'lecturer',
    department_id = coalesce(
      p.department_id,
      (select d.id from public.departments d where d.faculty_id = r.faculty_id order by d.name asc limit 1),
      (select d.id from public.departments d order by d.name asc limit 1)
    ),
    updated_at = now()
from ranked_deans r
where p.id = r.id
  and r.rn > 1;

-- 4. Deduplicate any legacy duplicate Admins (keep latest updated/created, demote extras to lecturer in first dept)
with ranked_admins as (
  select
    id,
    row_number() over (
      order by updated_at desc nulls last, created_at desc nulls last, id desc
    ) as rn
  from public.profiles
  where role = 'admin'
)
update public.profiles p
set role = 'lecturer',
    faculty_id = coalesce(
      p.faculty_id,
      (select d.faculty_id from public.departments d order by d.name asc limit 1)
    ),
    department_id = coalesce(
      p.department_id,
      (select d.id from public.departments d order by d.name asc limit 1)
    ),
    updated_at = now()
from ranked_admins r
where p.id = r.id
  and r.rn > 1;

-- 5. Enforce single-holder uniqueness at the PostgreSQL layer
create unique index if not exists profiles_one_hod_per_dept_idx
  on public.profiles(department_id)
  where role = 'hod' and department_id is not null;

create unique index if not exists profiles_one_dean_per_faculty_idx
  on public.profiles(faculty_id)
  where role = 'dean' and faculty_id is not null;

create unique index if not exists profiles_one_admin_idx
  on public.profiles((role))
  where role = 'admin';

-- 6. Ensure non-lecturers never hold active student_advisor chats or cohort links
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

update public.chats c
set status = 'archived',
    archived_at = coalesce(c.archived_at, now()),
    archived_reason = coalesce(c.archived_reason, 'Advisor role transitioned away from departmental lecturer'),
    updated_at = now()
from public.profiles p
where p.id = c.advisor_id
  and c.chat_kind = 'student_advisor'
  and c.status = 'active'
  and p.role <> 'lecturer';

notify pgrst, 'reload schema';

commit;
