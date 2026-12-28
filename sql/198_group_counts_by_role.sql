-- 198: who can change a WhatsApp group's member count goes by role. Run by hand, on staging first, after the file that adds
-- wa_groups.city_id. Safe to run more than once. It changes no rows.
--
-- The guard of sql/193 allowed only Mandala Scheduling, an admin, or the one login saved on the group. So Communication, and a centre
-- coordinator who is not the group's own point of contact, were refused with "You can only change the count of your own groups."
-- Now: admin, Mandala Scheduling and Communication for every group; a centre coordinator (role requester) for the groups of their own
-- centres (Team > centres). The login saved on a group no longer gives any right by itself.
-- Only the guard's function is replaced: its trigger stays, and set_group_count is not touched.

begin;

create or replace function public.guard_wa_group_count() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  -- auth.uid() is empty in the SQL editor and for the service key: those are not limited.
  if auth.uid() is null or new.members is not distinct from old.members then return new; end if;
  if coalesce(has_role('admin'), false) or coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('communication'), false) then
    return new;
  end if;
  if coalesce(has_role('requester'), false) and exists (
    select 1 from app_users u
     where lower(btrim(u.email)) = lower(btrim(auth.jwt() ->> 'email')) and u.active
       and old.city_id::text = any (u.centre_ids::text[])) then
    return new;
  end if;
  raise exception 'You can only change the count of the groups of your own centres.';
end $$;
revoke all on function public.guard_wa_group_count() from public, anon, authenticated;

commit;

-- The result: both true.
select exists (select 1 from pg_trigger where tgname = 'wa_groups_guard_count') as guard_on,
       pg_get_functiondef('public.guard_wa_group_count()'::regprocedure) like '%communication%' as by_role;

-- ROLLBACK: run the "create or replace function public.guard_wa_group_count()" part of sql/193_whatsapp_groups_fixes.sql again.
