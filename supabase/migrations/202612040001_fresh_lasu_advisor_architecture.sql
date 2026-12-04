-- LASU Advisor fresh architecture (DESTRUCTIVE to the legacy public data model).
-- Export production data and map it to this model before applying to a live project.
-- This migration intentionally supersedes the incremental prototype migrations.
begin;

drop table if exists public.super_admin_bootstrap_claims, public.student_result_courses, public.student_results, public.messages,
  public.adviser_assignments, public.department_hod_assignments, public.staff_profiles,
  public.students, public.profiles, public.academic_settings cascade;
drop trigger if exists on_auth_user_created_lasu_profile on auth.users;
drop trigger if exists on_auth_student_created on auth.users;
drop function if exists public.advance_academic_session(), public.can_access_student(uuid), public.can_message(uuid),
  public.can_provision_staff(text,text,text), public.claim_super_admin_bootstrap(), public.clear_stale_department_hod_assignment(),
  public.create_student_profile(), public.current_profile_department(), public.current_profile_faculty(),
  public.current_profile_level(), public.current_profile_name(), public.current_profile_role(),
  public.current_profile_session(), public.get_academic_analytics(), public.has_own_result_document(text),
  public.is_academic_admin(), public.is_assigned_adviser_for_current_student(uuid),
  public.is_department_lecturer(uuid,text), public.is_faculty_lecturer(uuid,text),
  public.protect_message_read_receipt(), public.protect_profile_role_and_cohort(),
  public.protect_role_specific_profile_data(), public.protect_system_admin_role(),
  public.release_super_admin_bootstrap_claim(), public.set_department_hod(text,uuid),
  public.sync_student_result_courses() cascade;
drop type if exists public.advisor_role cascade;
drop type if exists public.result_status cascade;

create type public.advisor_role as enum ('student','lecturer','hod','dean','admin');
create type public.result_status as enum ('verified','submitted','reviewed','rejected');

create table public.faculties (
  id uuid primary key default gen_random_uuid(), name text not null unique, created_at timestamptz not null default now()
);
create table public.departments (
  id uuid primary key default gen_random_uuid(), faculty_id uuid not null references public.faculties(id) on delete restrict,
  name text not null unique, code text not null unique, created_at timestamptz not null default now()
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade, full_name text not null check(length(btrim(full_name)) between 2 and 160),
  role public.advisor_role not null default 'student', email text, department_id uuid references public.departments(id) on delete restrict,
  faculty_id uuid references public.faculties(id) on delete restrict, staff_id text unique, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((role = 'student' and email is null and staff_id is null) or (role <> 'student' and email is not null and staff_id is not null))
);
create table public.student_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade, matric_no text not null unique check(matric_no = upper(regexp_replace(btrim(matric_no),'[[:space:]]+','','g'))),
  programme text not null, level smallint not null check(level in (100,200,300,400,500,600)), admission_session text not null check(admission_session ~ '^[0-9]{4}/[0-9]{4}$'), created_at timestamptz not null default now()
);
create table public.academic_terms (
  id uuid primary key default gen_random_uuid(), session text not null check(session ~ '^[0-9]{4}/[0-9]{4}$'), semester smallint not null check(semester in (1,2)), starts_on date, ends_on date, is_active boolean not null default false, unique(session,semester)
);
create unique index academic_terms_one_active on public.academic_terms(is_active) where is_active;
create table public.courses (
  id uuid primary key default gen_random_uuid(), department_id uuid not null references public.departments(id) on delete restrict,
  code text not null, title text not null, units smallint not null check(units between 1 and 12), unique(department_id,code)
);
create table public.curriculum_courses (
  id uuid primary key default gen_random_uuid(), course_id uuid not null references public.courses(id) on delete cascade,
  programme text not null, admission_session text not null, level smallint not null check(level in (100,200,300,400,500,600)), semester smallint not null check(semester in (1,2)), required boolean not null default true,
  unique(course_id,programme,admission_session,level,semester)
);
create table public.adviser_assignments (
  id uuid primary key default gen_random_uuid(), lecturer_id uuid not null references public.profiles(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict, programme text not null, admission_session text not null, level smallint not null check(level in (100,200,300,400,500,600)),
  starts_at timestamptz not null default now(), ends_at timestamptz, unique(department_id,programme,admission_session,level,ends_at)
);
create table public.result_submissions (
  id uuid primary key default gen_random_uuid(), student_id uuid not null references public.profiles(id) on delete cascade,
  term_id uuid references public.academic_terms(id) on delete set null, document_name text not null check(length(document_name) between 1 and 255), storage_path text,
  ocr_matric_no text not null, ocr_text text not null, status public.result_status not null default 'verified', submitted_at timestamptz not null default now(), reviewed_by uuid references public.profiles(id), reviewed_at timestamptz,
  unique(student_id,term_id), check(ocr_matric_no = upper(regexp_replace(btrim(ocr_matric_no),'[[:space:]]+','','g')))
);
create table public.result_courses (
  id uuid primary key default gen_random_uuid(), submission_id uuid not null references public.result_submissions(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null, course_code text not null, course_title text, units smallint not null check(units between 1 and 12), score numeric(5,2) not null check(score between 0 and 100), grade char(1) not null check(grade in ('A','B','C','D','E','F')), grade_point numeric(2,1) not null check(grade_point between 0 and 5), unique(submission_id,course_code)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(), sender_id uuid not null references public.profiles(id) on delete cascade, recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check(length(btrim(body)) between 1 and 10000), created_at timestamptz not null default now(), read_at timestamptz, check(sender_id <> recipient_id)
);
create table public.audit_events (
  id bigint generated always as identity primary key, actor_id uuid references public.profiles(id) on delete set null, action text not null, entity_type text not null, entity_id text, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);

create index profiles_department_role_idx on public.profiles(department_id,role);
create index student_profiles_cohort_idx on public.student_profiles(admission_session,level);
create index adviser_assignments_scope_idx on public.adviser_assignments(department_id,programme,admission_session,level) where ends_at is null;
create index result_submissions_student_idx on public.result_submissions(student_id,submitted_at desc);
create index result_courses_submission_idx on public.result_courses(submission_id);
create index messages_recipient_created_idx on public.messages(recipient_id,created_at desc);
create index messages_sender_created_idx on public.messages(sender_id,created_at desc);

-- Only this trigger may make public student identities. It deliberately ignores names on OCR documents.
create or replace function public.create_student_profile() returns trigger language plpgsql security definer set search_path=public as $$
declare dept uuid;
begin
 if new.raw_user_meta_data->>'account_type' <> 'student' then return new; end if;
 select id into dept from public.departments where name = new.raw_user_meta_data->>'department';
 if dept is null then raise exception 'Unknown department'; end if;
 insert into public.profiles(id,full_name,role,department_id,faculty_id) select new.id, btrim(new.raw_user_meta_data->>'full_name'),'student',d.id,d.faculty_id from public.departments d where d.id=dept;
 insert into public.student_profiles(user_id,matric_no,programme,level,admission_session) values(new.id,upper(regexp_replace(btrim(new.raw_user_meta_data->>'matric_no'),'[[:space:]]+','','g')),coalesce(nullif(btrim(new.raw_user_meta_data->>'programme'),''),new.raw_user_meta_data->>'department'),(new.raw_user_meta_data->>'level')::smallint,(new.raw_user_meta_data->>'admission_session'));
 return new;
end $$;
create trigger on_auth_student_created after insert on auth.users for each row execute procedure public.create_student_profile();

create or replace function public.current_role() returns public.advisor_role language sql stable security definer set search_path=public as $$ select role from public.profiles where id=(select auth.uid()) $$;
create or replace function public.current_faculty_id() returns uuid language sql stable security definer set search_path=public as $$ select faculty_id from public.profiles where id=(select auth.uid()) $$;
create or replace function public.current_department_id() returns uuid language sql stable security definer set search_path=public as $$ select department_id from public.profiles where id=(select auth.uid()) $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$ select public.current_role()='admin' $$;
create or replace function public.is_same_department(target uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.profiles mine join public.profiles theirs on theirs.id=target where mine.id=(select auth.uid()) and mine.department_id=theirs.department_id) $$;
create or replace function public.is_assigned_adviser(target_student uuid) returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.profiles p join public.student_profiles s on s.user_id=p.id join public.adviser_assignments a on a.department_id=p.department_id and a.programme=s.programme and a.admission_session=s.admission_session and a.level=s.level where p.id=target_student and a.lecturer_id=(select auth.uid()) and a.ends_at is null) $$;
create or replace function public.can_view_student(target uuid) returns boolean language sql stable security definer set search_path=public as $$ select target=(select auth.uid()) or public.is_admin() or (public.current_role()='hod' and public.is_same_department(target)) or (public.current_role()='lecturer' and public.is_assigned_adviser(target)) $$;
create or replace function public.can_message(recipient uuid) returns boolean language sql stable security definer set search_path=public as $$
 select case public.current_role()
 when 'student' then exists(select 1 from public.profiles r where r.id=recipient and r.role='lecturer' and public.is_assigned_adviser((select auth.uid())))
 when 'lecturer' then public.is_assigned_adviser(recipient) or exists(select 1 from public.profiles r where r.id=recipient and r.role='hod' and public.is_same_department(recipient))
 when 'hod' then exists(select 1 from public.profiles r where r.id=recipient and ((r.role='lecturer' and public.is_same_department(recipient)) or (r.role='dean' and r.faculty_id=(select faculty_id from public.profiles where id=(select auth.uid())))))
 when 'dean' then exists(select 1 from public.profiles r where r.id=recipient and r.role='hod' and r.faculty_id=(select faculty_id from public.profiles where id=(select auth.uid())))
 when 'admin' then true else false end $$;
create or replace function public.calculate_grade(score numeric) returns table(grade char(1),grade_point numeric) language sql immutable as $$ select case when score>=70 then 'A' when score>=60 then 'B' when score>=50 then 'C' when score>=45 then 'D' when score>=40 then 'E' else 'F' end::char(1),case when score>=70 then 5 when score>=60 then 4 when score>=50 then 3 when score>=45 then 2 when score>=40 then 1 else 0 end::numeric $$;
create or replace function public.submit_ocr_result(ocr_text text,document_name text,term_id uuid default null) returns uuid language plpgsql security definer set search_path=public as $$
declare expected text; found text; submission uuid;
begin
 if public.current_role()<>'student' then raise exception 'Only students may submit results'; end if;
 select matric_no into expected from public.student_profiles where user_id=(select auth.uid());
 found:=upper(regexp_replace(coalesce(ocr_text,''),'[[:space:]]+','','g'));
 if position(expected in found)=0 then raise exception 'The OCR result does not contain your matriculation or registration number'; end if;
 insert into public.result_submissions(student_id,term_id,document_name,ocr_matric_no,ocr_text) values((select auth.uid()),term_id,btrim(document_name),expected,ocr_text) returning id into submission;
 insert into public.audit_events(actor_id,action,entity_type,entity_id) values((select auth.uid()),'ocr_verified','result_submission',submission::text); return submission;
end $$;
create or replace function public.send_message(recipient uuid,body text) returns uuid language plpgsql security definer set search_path=public as $$ declare output uuid; begin if not public.can_message(recipient) then raise exception 'This recipient is outside your authorised communication scope'; end if; insert into public.messages(sender_id,recipient_id,body) values((select auth.uid()),recipient,btrim(body)) returning id into output; return output; end $$;
create or replace function public.my_messages() returns table(id uuid,sender_name text,body text,created_at timestamptz,read_at timestamptz) language sql stable security definer set search_path=public as $$ select m.id,p.full_name,m.body,m.created_at,m.read_at from public.messages m join public.profiles p on p.id=m.sender_id where m.sender_id=(select auth.uid()) or m.recipient_id=(select auth.uid()) order by m.created_at desc limit 100 $$;
create or replace function public.dashboard_summary() returns jsonb language plpgsql stable security definer set search_path=public as $$ declare r public.advisor_role:=public.current_role(); begin return jsonb_build_object('academic_records',case when r='student' then (select count(*) from public.result_submissions where student_id=(select auth.uid())) when r='lecturer' then (select count(*) from public.result_submissions x where public.is_assigned_adviser(x.student_id)) when r='hod' then (select count(*) from public.result_submissions x join public.profiles p on p.id=x.student_id where public.is_same_department(p.id)) when r='dean' then (select count(*) from public.result_submissions x join public.profiles p on p.id=x.student_id where p.faculty_id=(select faculty_id from public.profiles where id=(select auth.uid()))) else (select count(*) from public.result_submissions) end,'unread_messages',(select count(*) from public.messages where recipient_id=(select auth.uid()) and read_at is null),'at_risk_students',0); end $$;

alter table public.faculties enable row level security; alter table public.departments enable row level security; alter table public.profiles enable row level security; alter table public.student_profiles enable row level security; alter table public.academic_terms enable row level security; alter table public.courses enable row level security; alter table public.curriculum_courses enable row level security; alter table public.adviser_assignments enable row level security; alter table public.result_submissions enable row level security; alter table public.result_courses enable row level security; alter table public.messages enable row level security; alter table public.audit_events enable row level security;
create policy "reference read" on public.faculties for select to authenticated using(true); create policy "department read" on public.departments for select to authenticated using(true); create policy "term read" on public.academic_terms for select to authenticated using(true); create policy "course read" on public.courses for select to authenticated using(true); create policy "curriculum read" on public.curriculum_courses for select to authenticated using(true);
create policy "profile scoped read" on public.profiles for select to authenticated using(id=(select auth.uid()) or public.is_admin() or (role='student' and public.can_view_student(id)) or (public.current_role()='hod' and public.is_same_department(id)) or (public.current_role()='dean' and faculty_id=public.current_faculty_id()));
create policy "own student details" on public.student_profiles for select to authenticated using(user_id=(select auth.uid()) or public.can_view_student(user_id));
create policy "assignment scope read" on public.adviser_assignments for select to authenticated using(lecturer_id=(select auth.uid()) or (public.current_role()='hod' and department_id=public.current_department_id()) or public.is_admin());
create policy "result scope read" on public.result_submissions for select to authenticated using(public.can_view_student(student_id)); create policy "course result scope read" on public.result_courses for select to authenticated using(exists(select 1 from public.result_submissions s where s.id=submission_id and public.can_view_student(s.student_id)));
create policy "message participant read" on public.messages for select to authenticated using(sender_id=(select auth.uid()) or recipient_id=(select auth.uid())); create policy "audit admin only" on public.audit_events for select to authenticated using(public.is_admin());
revoke all on function public.current_role(),public.current_faculty_id(),public.current_department_id(),public.is_admin(),public.is_same_department(uuid),public.is_assigned_adviser(uuid),public.can_view_student(uuid),public.can_message(uuid),public.calculate_grade(numeric),public.submit_ocr_result(text,text,uuid),public.send_message(uuid,text),public.my_messages(),public.dashboard_summary() from public,anon;
grant execute on function public.current_role(),public.current_faculty_id(),public.current_department_id(),public.is_admin(),public.is_same_department(uuid),public.is_assigned_adviser(uuid),public.can_view_student(uuid),public.can_message(uuid),public.calculate_grade(numeric),public.submit_ocr_result(text,text,uuid),public.send_message(uuid,text),public.my_messages(),public.dashboard_summary() to authenticated;

insert into public.faculties(name) values ('Faculty of Computing & Information Technology') on conflict do nothing;
insert into public.departments(faculty_id,name,code) select f.id,x.name,x.code from public.faculties f cross join (values ('Software Engineering','SWE'),('Cybersecurity','CYB'),('Data Science','DAS'),('Information and Communication Technology','ICT'),('Computer Science','CSC')) x(name,code) where f.name='Faculty of Computing & Information Technology' on conflict do nothing;
commit;
