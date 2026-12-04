-- These functions are either trigger-only or server-only. Keep recovery data
-- inaccessible through PostgREST and remove the obsolete anonymous preflight.
begin;

revoke execute on function public.check_matric_available(text) from anon;

alter function public.calculate_grade(numeric) set search_path = public;

commit;
