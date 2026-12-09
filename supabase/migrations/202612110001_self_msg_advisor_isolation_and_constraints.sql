-- LASU Advisor: Block Self-Messaging, Enforce Student Current-Advisor-Only Isolation,
-- and Guarantee At Most 1 Active Lecturer Per Cohort
begin;

-- 1. Deduplicate active adviser_assignments by (department_id, level) so each cohort has at most ONE active lecturer
with ranked_cohorts as (
  select
    id,
    row_number() over (
      partition by department_id, level
      order by starts_at desc, id desc
    ) as rn
  from public.adviser_assignments
  where ends_at is null
)
update public.adviser_assignments aa
set ends_at = now()
from ranked_cohorts rc
where aa.id = rc.id
  and rc.rn > 1;

create unique index if not exists adviser_assignments_one_active_cohort_idx
  on public.adviser_assignments(department_id, level)
  where ends_at is null;

-- 2. Harden can_message(recipient) to ALWAYS reject self-messaging and restrict students strictly to their current active lecturer advisor
create or replace function public.can_message(recipient uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when recipient is null or recipient = (select auth.uid()) then false
    when public.current_role() = 'student' then exists (
      select 1
      from public.profiles r
      join public.profiles me on me.id = (select auth.uid())
      join public.student_profiles sp on sp.user_id = me.id
      left join public.adviser_assignments aa
        on aa.department_id = me.department_id
       and aa.level = least(400, sp.level)
       and aa.ends_at is null
      where r.id = recipient
        and r.role = 'lecturer'
        and r.department_id = me.department_id
        and (
          aa.lecturer_id = recipient
          or (aa.lecturer_id is null and sp.assigned_advisor_id = recipient)
        )
    )
    when public.current_role() = 'lecturer' then exists (
      select 1
      from public.profiles r
      where r.id = recipient
        and public.is_same_department(recipient)
        and (
          (r.role = 'student' and public.is_assigned_adviser(recipient))
          or r.role = 'hod'
        )
    )
    when public.current_role() = 'hod' then exists (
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
    when public.current_role() = 'dean' then exists (
      select 1
      from public.profiles r
      where r.id = recipient
        and r.role in ('hod', 'lecturer', 'student')
        and r.faculty_id is not null
        and r.faculty_id = public.current_faculty_id()
    )
    when public.current_role() = 'admin' then exists (
      select 1 from public.profiles r where r.id = recipient
    )
    else false
  end
$$;

-- 3. Harden send_message RPC to reject self-messaging explicitly
create or replace function public.send_message(recipient uuid, body text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  output uuid;
begin
  if recipient is null or recipient = (select auth.uid()) then
    raise exception 'You cannot send a message to yourself';
  end if;
  if not public.can_message(recipient) then
    raise exception 'This recipient is outside your authorised communication scope';
  end if;
  insert into public.messages(sender_id, recipient_id, body)
  values ((select auth.uid()), recipient, btrim(body))
  returning id into output;
  return output;
end
$$;

-- 4. Archive any legacy staff/non-lecturer active chats involving students if non-advisor
update public.chats c
set status = 'archived',
    archived_at = coalesce(c.archived_at, now()),
    archived_reason = coalesce(c.archived_reason, 'Restricted to current direct level advisor'),
    updated_at = now()
from public.profiles st
where st.id = c.student_id
  and st.role = 'student'
  and c.status = 'active'
  and c.chat_kind <> 'student_advisor';

-- 5. Enforce non-self & scope check on messages insert RLS policy
drop policy if exists "message participant send" on public.messages;
create policy "message participant send"
  on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and recipient_id <> (select auth.uid())
    and public.can_message(recipient_id)
  );

-- 6. Enforce non-self & strict student scope on chats read/insert RLS policies
drop policy if exists "chat participant read" on public.chats;
create policy "chat participant read"
  on public.chats
  for select to authenticated
  using (
    (
      student_id = (select auth.uid())
      and advisor_id <> (select auth.uid())
      and (
        public.current_role() <> 'student'
        or (
          chat_kind = 'student_advisor'
          and status = 'active'
          and public.can_message(advisor_id)
        )
      )
    )
    or (
      advisor_id = (select auth.uid())
      and student_id <> (select auth.uid())
      and public.current_role() <> 'student'
    )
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

notify pgrst, 'reload schema';

commit;
