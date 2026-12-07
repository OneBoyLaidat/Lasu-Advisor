-- LASU Advisor: 1-level-per-lecturer enforcement, 100L-400L cohort cap, and complete removal of complaints & adviser remarks
begin;

-- 1. Completely remove complaints and adviser remarks tables & policies
drop table if exists public.student_complaints cascade;
drop table if exists public.adviser_remarks cascade;

-- 2. Cap department class cohorts at 100L–400L
delete from public.department_classes
where level > 400;

do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.department_classes'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%level%'
  loop
    execute format('alter table public.department_classes drop constraint if exists %I', v_constraint.conname);
  end loop;
end $$;

alter table public.department_classes
  add constraint department_classes_level_100_400_check
  check (level in (100, 200, 300, 400));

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
    (new.id, 400, true)
  on conflict (department_id, level) do nothing;
  return new;
end
$$;

-- 3. End any >400L active assignments or clamp legacy student profiles > 400L
update public.adviser_assignments
set ends_at = coalesce(ends_at, now())
where level > 400
  and ends_at is null;

update public.student_profiles
set level = 400
where level > 400;

-- 4. Deduplicate active adviser_assignments so every lecturer holds at most ONE active level cohort
with ranked as (
  select
    id,
    row_number() over (
      partition by lecturer_id
      order by starts_at desc, id desc
    ) as rn
  from public.adviser_assignments
  where ends_at is null
)
update public.adviser_assignments aa
set ends_at = now()
from ranked r
where aa.id = r.id
  and r.rn > 1;

create unique index if not exists adviser_assignments_one_active_level_idx
  on public.adviser_assignments(lecturer_id)
  where ends_at is null;

-- 5. Update assign_cohort_advisor RPC: enforce 100L-400L + block assigning lecturer who already has another active level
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
  where id = new_advisor_id and role in ('lecturer', 'hod');

  if v_advisor_name is null then
    raise exception 'Selected advisor was not found';
  end if;

  if v_advisor_dept <> v_dept_id then
    raise exception 'HOD can only assign advisors within their department';
  end if;

  -- Check 1-level-per-lecturer rule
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

-- 6. Idempotent unassign RPC for HOD cohort management
create or replace function public.unassign_cohort_advisor(
  target_level smallint,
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
  v_prev_advisor_id uuid;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  if v_actor_role <> 'hod' then
    raise exception 'Only a Head of Department may unassign cohort level advisors';
  end if;

  if v_dept_id is null then
    raise exception 'Head of Department must belong to an academic department';
  end if;

  if target_level not in (100, 200, 300, 400) then
    raise exception 'Cohort level must be between 100 and 400 Level';
  end if;

  select lecturer_id into v_prev_advisor_id
  from public.adviser_assignments
  where department_id = v_dept_id
    and level = target_level
    and ends_at is null
  limit 1;

  if v_prev_advisor_id is null then
    return jsonb_build_object(
      'ok', true,
      'already_unassigned', true,
      'level', target_level,
      'unassigned_count', 0
    );
  end if;

  update public.adviser_assignments
  set ends_at = now()
  where department_id = v_dept_id
    and level = target_level
    and ends_at is null;

  update public.student_profiles sp
  set assigned_advisor_id = null
  from public.profiles p
  where sp.user_id = p.id
    and p.role = 'student'
    and p.department_id = v_dept_id
    and sp.level = target_level;

  get diagnostics v_count = row_count;

  update public.chats c
  set status = 'archived',
      archived_at = now(),
      archived_reason = coalesce(nullif(btrim(reason), ''), format('%s Level advisor unassigned by HOD', target_level)),
      updated_at = now()
  from public.profiles p
  join public.student_profiles sp on sp.user_id = p.id
  where c.student_id = p.id
    and p.role = 'student'
    and p.department_id = v_dept_id
    and sp.level = target_level
    and c.chat_kind = 'student_advisor'
    and c.status = 'active';

  return jsonb_build_object(
    'ok', true,
    'level', target_level,
    'previous_advisor_id', v_prev_advisor_id,
    'unassigned_count', v_count
  );
end
$$;

grant execute on function public.unassign_cohort_advisor(smallint, text) to authenticated;

commit;
