-- LASU Advisor cohort level advising, admin result exclusion & access code removal:
-- 1. Remove access_code column & regenerate_access_code() across all roles
-- 2. Exclude admin from viewing student results (can_view_student, dashboard_summary)
-- 3. Group cohorts by department + level across the department
-- 4. Restrict cohort advisor assignment & reassignment strictly to Head of Department (hod)

begin;

-- 1. Remove access_code & regenerate_access_code
drop function if exists public.regenerate_access_code() cascade;
alter table public.profiles drop column if exists access_code;

-- 2. Update is_assigned_adviser to match whole level cohorts in the advisor's department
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
     and a.level = s.level
     and a.ends_at is null
    where s.user_id = target_student
      and (
        s.assigned_advisor_id = (select auth.uid())
        or a.lecturer_id = (select auth.uid())
      )
  )
$$;

-- 3. Exclude admin from viewing student results; allow student, scoped lecturer, HOD (dept), Dean (faculty)
create or replace function public.can_view_student(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    target = (select auth.uid())
    or (public.current_role() = 'hod' and public.is_same_department(target))
    or (public.current_role() = 'lecturer' and public.is_assigned_adviser(target))
    or (
      public.current_role() = 'dean'
      and exists(
        select 1
        from public.profiles mine
        join public.profiles theirs on theirs.id = target
        where mine.id = (select auth.uid())
          and mine.faculty_id = theirs.faculty_id
      )
    )
$$;

-- Keep student_profiles readable for scoped staff & admin account directory without exposing results to admin
drop policy if exists "own student details" on public.student_profiles;
create policy "own student details"
  on public.student_profiles
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_view_student(user_id)
    or public.is_admin()
  );

-- 4. Ensure dashboard_summary never exposes result submission counts to admin
create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.advisor_role := public.current_role();
begin
  return jsonb_build_object(
    'academic_records',
    case
      when r = 'student' then (select count(*) from public.result_submissions where student_id = (select auth.uid()))
      when r = 'lecturer' then (select count(*) from public.result_submissions x where public.is_assigned_adviser(x.student_id))
      when r = 'hod' then (select count(*) from public.result_submissions x join public.profiles p on p.id = x.student_id where public.is_same_department(p.id))
      when r = 'dean' then (select count(*) from public.result_submissions x join public.profiles p on p.id = x.student_id where p.faculty_id = (select faculty_id from public.profiles where id = (select auth.uid())))
      else 0
    end,
    'unread_messages',
    (select count(*) from public.messages where recipient_id = (select auth.uid()) and read_at is null),
    'at_risk_students',
    0
  );
end
$$;

-- 5. HOD-only cohort advisor assignment RPC (assigns/reassigns EVERY student at target_level in HOD's department)
create or replace function public.assign_cohort_advisor(
  target_level smallint,
  new_advisor_id uuid,
  admission_session text default null,
  reason text default 'Level cohort advisor assigned by Head of Department'
)
returns integer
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

  if target_level not in (100, 200, 300, 400, 500, 600) then
    raise exception 'Invalid academic level';
  end if;

  select name into v_dept_name from public.departments where id = v_dept_id;

  select full_name, department_id
  into v_advisor_name, v_advisor_dept
  from public.profiles
  where id = new_advisor_id and role in ('lecturer', 'hod');

  if v_advisor_name is null then
    raise exception 'Selected advisor was not found';
  end if;

  if v_advisor_dept <> v_dept_id then
    raise exception 'HOD can only assign advisors within their department';
  end if;

  v_session := coalesce(
    nullif(btrim(admission_session), ''),
    (select min(sp.admission_session)
     from public.student_profiles sp
     join public.profiles p on p.id = sp.user_id
     where p.department_id = v_dept_id and p.role = 'student' and sp.level = target_level),
    'ALL'
  );

  -- End any existing active cohort assignments for this department + level
  update public.adviser_assignments
  set ends_at = now()
  where department_id = v_dept_id
    and level = target_level
    and ends_at is null;

  -- Record the active department-level cohort assignment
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

  -- Reassign EVERY student in this department at target_level
  for v_student in
    select p.id as student_id, p.full_name as student_name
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
    format('You are now the level advisor for %s Level (%s student(s)) in %s.', target_level, v_count, coalesce(v_dept_name, 'your department')),
    '/dashboard/messages',
    jsonb_build_object('level', target_level, 'student_count', v_count)
  );

  insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
  values (
    v_actor,
    'cohort_advisor_assigned',
    'adviser_assignment',
    target_level::text,
    jsonb_build_object('new_advisor_id', new_advisor_id, 'department_id', v_dept_id, 'level', target_level, 'students_updated', v_count, 'reason', reason)
  );

  return v_count;
end
$$;

-- Restrict legacy reassign_student_advisor RPC to HOD only as well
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
  v_level smallint;
  v_dept uuid;
begin
  if public.current_role() <> 'hod' then
    raise exception 'Only a Head of Department may reassign level advisors';
  end if;

  select sp.level, p.department_id
  into v_level, v_dept
  from public.student_profiles sp
  join public.profiles p on p.id = sp.user_id
  where sp.user_id = target_student_id;

  if v_level is null or v_dept <> public.current_department_id() then
    raise exception 'Target student not found in your department';
  end if;

  perform public.assign_cohort_advisor(v_level, new_advisor_id, null, reason);

  return (
    select id
    from public.chats
    where student_id = target_student_id
      and advisor_id = new_advisor_id
      and status = 'active'
    limit 1
  );
end
$$;

revoke all on function public.assign_cohort_advisor(smallint, uuid, text, text) from public, anon;
grant execute on function public.assign_cohort_advisor(smallint, uuid, text, text) to authenticated;

commit;
