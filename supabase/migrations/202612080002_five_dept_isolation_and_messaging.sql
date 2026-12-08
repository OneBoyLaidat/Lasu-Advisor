-- LASU Advisor: 5-Department Faculty Hierarchy, Cross-Department Assignment Blocking & Scoped Direct Messaging
begin;

-- 1. Ensure all 5 Faculty departments and their 100L–400L cohorts exist cleanly under the primary faculty
do $$
declare
  v_faculty_id uuid;
begin
  select d.faculty_id
  into v_faculty_id
  from public.departments d
  where d.code = 'CSC'
  limit 1;

  if v_faculty_id is null then
    select id into v_faculty_id
    from public.faculties
    order by created_at asc
    limit 1;
  end if;

  if v_faculty_id is null then
    insert into public.faculties (name)
    values ('Faculty of Computing & Information Technology')
    returning id into v_faculty_id;
  end if;

  insert into public.departments (faculty_id, name, code)
  values
    (v_faculty_id, 'Software Engineering', 'SWE'),
    (v_faculty_id, 'Information and Communication Technology', 'ICT'),
    (v_faculty_id, 'Cybersecurity', 'CYB'),
    (v_faculty_id, 'Data Science', 'DAS'),
    (v_faculty_id, 'Computer Science', 'CSC')
  on conflict (code) do update
    set faculty_id = coalesce(public.departments.faculty_id, excluded.faculty_id);

  insert into public.department_classes (department_id, level, is_active)
  select d.id, lvl.level, true
  from public.departments d
  cross join (values (100::smallint), (200::smallint), (300::smallint), (400::smallint)) as lvl(level)
  where d.code in ('SWE', 'ICT', 'CYB', 'DAS', 'CSC')
  on conflict (department_id, level) do update
    set is_active = true;
end $$;

-- 2. Clean up any legacy cross-department advisor assignments or student-advisor links
update public.adviser_assignments aa
set ends_at = coalesce(aa.ends_at, now())
from public.profiles lec
where lec.id = aa.lecturer_id
  and aa.ends_at is null
  and (
    lec.department_id is distinct from aa.department_id
    or lec.role not in ('lecturer', 'hod')
  );

update public.student_profiles sp
set assigned_advisor_id = null
from public.profiles st, public.profiles adv
where st.id = sp.user_id
  and adv.id = sp.assigned_advisor_id
  and (
    st.department_id is distinct from adv.department_id
    or adv.role not in ('lecturer', 'hod')
  );

update public.chats c
set status = 'archived',
    archived_at = coalesce(c.archived_at, now()),
    archived_reason = coalesce(c.archived_reason, 'Cross-department scope cleanup'),
    updated_at = now()
from public.profiles st, public.profiles adv
where c.chat_kind = 'student_advisor'
  and c.status = 'active'
  and st.id = c.student_id
  and adv.id = c.advisor_id
  and st.department_id is distinct from adv.department_id;

-- 3. Strict database triggers blocking cross-department lecturer <-> cohort <-> student assignments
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

  if v_lec_role is null or v_lec_role not in ('lecturer', 'hod') then
    raise exception 'Only a departmental lecturer or HOD may be assigned to a cohort';
  end if;

  if v_lec_dept is null or v_lec_dept <> new.department_id then
    raise exception 'Cross-department assignment blocked: lecturer and cohort must belong to the same department';
  end if;

  return new;
end
$$;

drop trigger if exists trg_enforce_same_dept_adviser_assignment on public.adviser_assignments;
create trigger trg_enforce_same_dept_adviser_assignment
  before insert or update of lecturer_id, department_id, level
  on public.adviser_assignments
  for each row execute procedure public.enforce_same_dept_adviser_assignment();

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

  if v_advisor_role is null or v_advisor_role not in ('lecturer', 'hod') then
    raise exception 'Assigned advisor must be an academic staff member';
  end if;

  if v_student_dept is null or v_advisor_dept is null or v_student_dept <> v_advisor_dept then
    raise exception 'Cross-department advisor link blocked: student and level advisor must belong to the same department';
  end if;

  return new;
end
$$;

drop trigger if exists trg_enforce_same_dept_student_advisor on public.student_profiles;
create trigger trg_enforce_same_dept_student_advisor
  before insert or update of assigned_advisor_id, level
  on public.student_profiles
  for each row execute procedure public.enforce_same_dept_student_advisor();

create or replace function public.sync_assignments_on_profile_dept_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.department_id is distinct from new.department_id or old.role is distinct from new.role then
    update public.adviser_assignments
    set ends_at = now()
    where lecturer_id = new.id
      and ends_at is null
      and (department_id is distinct from new.department_id or new.role not in ('lecturer', 'hod'));

    update public.student_profiles
    set assigned_advisor_id = null
    where assigned_advisor_id = new.id
      and exists (
        select 1 from public.profiles st
        where st.id = student_profiles.user_id
          and (st.department_id is distinct from new.department_id or new.role not in ('lecturer', 'hod'))
      );

    if new.role = 'student' and old.department_id is distinct from new.department_id then
      update public.student_profiles
      set assigned_advisor_id = null
      where user_id = new.id;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists trg_sync_assignments_on_profile_dept_change on public.profiles;
create trigger trg_sync_assignments_on_profile_dept_change
  after update of department_id, role
  on public.profiles
  for each row execute procedure public.sync_assignments_on_profile_dept_change();

-- 4. Update visibility & messaging helper functions for Faculty Dean + 5-Dept HOD isolation + strict same-department Lecturers/Students
create or replace function public.is_same_department(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1
    from public.profiles mine
    join public.profiles theirs on theirs.id = target
    where mine.id = (select auth.uid())
      and mine.department_id is not null
      and mine.department_id = theirs.department_id
  )
$$;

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
    join public.profiles adv on adv.id = (select auth.uid())
    left join public.adviser_assignments a
      on a.department_id = p.department_id
     and a.level = s.level
     and a.ends_at is null
    where s.user_id = target_student
      and p.department_id is not null
      and adv.department_id = p.department_id
      and (
        s.assigned_advisor_id = (select auth.uid())
        or (s.assigned_advisor_id is null and a.lecturer_id = (select auth.uid()))
      )
  )
$$;

create or replace function public.can_view_student(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    target = (select auth.uid())
    or public.is_admin()
    or (public.current_role() = 'hod' and public.is_same_department(target))
    or (
      public.current_role() = 'lecturer'
      and public.is_same_department(target)
      and public.is_assigned_adviser(target)
    )
    or (
      public.current_role() = 'dean'
      and exists (
        select 1
        from public.profiles mine
        join public.profiles theirs on theirs.id = target
        where mine.id = (select auth.uid())
          and mine.faculty_id is not null
          and mine.faculty_id = theirs.faculty_id
      )
    )
$$;

create or replace function public.can_message(recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case public.current_role()
    when 'student' then exists (
      select 1
      from public.profiles r
      join public.profiles me on me.id = (select auth.uid())
      join public.student_profiles sp on sp.user_id = me.id
      left join public.adviser_assignments aa
        on aa.department_id = me.department_id
       and aa.level = sp.level
       and aa.ends_at is null
      where r.id = recipient
        and r.role in ('lecturer', 'hod')
        and r.department_id = me.department_id
        and (
          sp.assigned_advisor_id = recipient
          or (sp.assigned_advisor_id is null and aa.lecturer_id = recipient)
        )
    )
    when 'lecturer' then exists (
      select 1
      from public.profiles r
      where r.id = recipient
        and public.is_same_department(recipient)
        and (
          (r.role = 'student' and public.is_assigned_adviser(recipient))
          or r.role = 'hod'
        )
    )
    when 'hod' then exists (
      select 1
      from public.profiles r
      where r.id = recipient
        and (
          (r.role in ('lecturer', 'student') and public.is_same_department(recipient))
          or (
            r.role = 'dean'
            and r.faculty_id is not null
            and r.faculty_id = public.current_faculty_id()
          )
        )
    )
    when 'dean' then exists (
      select 1
      from public.profiles r
      where r.id = recipient
        and r.role in ('hod', 'lecturer', 'student')
        and r.faculty_id is not null
        and r.faculty_id = public.current_faculty_id()
    )
    when 'admin' then true
    else false
  end
$$;

-- 5. Update chats & messages RLS so Dean, HOD, Lecturer, and Student scoped threads work cleanly
drop policy if exists "chat participant read" on public.chats;
create policy "chat participant read"
  on public.chats
  for select to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
    or (public.current_role() = 'hod' and public.is_same_department(student_id))
    or (
      public.current_role() = 'dean'
      and exists (
        select 1
        from public.profiles st
        where st.id = chats.student_id
          and st.faculty_id = public.current_faculty_id()
      )
    )
  );

drop policy if exists "chat participant create" on public.chats;
create policy "chat participant create"
  on public.chats
  for insert to authenticated
  with check (
    (student_id = (select auth.uid()) and public.can_message(advisor_id))
    or (advisor_id = (select auth.uid()) and public.can_message(student_id))
    or public.is_admin()
  );

drop policy if exists "chat participant update" on public.chats;
create policy "chat participant update"
  on public.chats
  for update to authenticated
  using (
    student_id = (select auth.uid())
    or advisor_id = (select auth.uid())
    or public.is_admin()
  );

drop policy if exists "message participant send" on public.messages;
create policy "message participant send"
  on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (
      public.can_message(recipient_id)
      or exists (
        select 1
        from public.chats c
        where c.id = messages.chat_id
          and c.status = 'active'
          and (c.student_id = (select auth.uid()) or c.advisor_id = (select auth.uid()))
      )
    )
  );

commit;
