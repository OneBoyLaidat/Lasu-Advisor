-- Finalize production authentication/profile synchronization after the architecture migration.
-- Service-role API routes provision new accounts; client sessions never create profiles.
begin;

-- The auth trigger is an internal database hook, not a public RPC endpoint.
revoke all on function public.create_student_profile() from public, anon, authenticated;

-- Keep profile reads narrowly scoped while allowing every signed-in user to load
-- their own role immediately after sign-in. The helper functions are SECURITY
-- DEFINER specifically to avoid policies recursively querying public.profiles.
drop policy if exists "profile scoped read" on public.profiles;
create policy "profile scoped read"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or public.is_admin()
    or (role = 'student' and public.can_view_student(id))
    or (public.current_role() = 'hod' and public.is_same_department(id))
    or (public.current_role() = 'dean' and faculty_id = public.current_faculty_id())
  );

-- Admin/service provisioning bypasses RLS, while normal authenticated reads use
-- the policies above. Explicit privileges make the REST API contract unambiguous.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.student_profiles to authenticated;
grant all on public.profiles, public.student_profiles, public.account_recovery to service_role;

commit;
