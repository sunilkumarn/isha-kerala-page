-- 193: three small additions to the WhatsApp groups (sql/190_whatsapp_groups.sql and 191_import_whatsapp_groups.sql). Run by hand, on
-- staging first, after those two. Safe to run more than once.
--
--   1. mandala_program_choices(): the names of the active programs, for the Mandala Home setting "which programs create a mandala group".
--      Mandala Scheduling cannot read Program setup itself, so without this its list is empty. It gives the names only.
--   2. A guard on the member count. set_group_count let any point of contact change a group that has NO point of contact yet, which is every
--      imported group. Now only Mandala Scheduling, an admin, or the group's own point of contact can. set_group_count is not touched.
--   3. The imported Mandala groups have all ended: they become Closed. They stay in the list (Status: Closed), and one
--      that is in fact still running is opened again by marking it on its program in Mandala Home. Only groups with no program and no
--      start day are closed; a group made or marked in Mandala Home always has both.

begin;

create or replace function public.mandala_program_choices() returns table (name text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('admin'), false)) then raise exception 'Not allowed.'; end if;
  return query select ps.name from program_setup ps where ps.active order by ps.sort_order nulls last, ps.name;
end $$;
revoke all on function public.mandala_program_choices() from public, anon;
grant execute on function public.mandala_program_choices() to authenticated, service_role;

-- auth.uid() is empty in the SQL editor and for the service key: those are not limited.
create or replace function public.guard_wa_group_count() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null and new.members is distinct from old.members
     and not coalesce(has_role('mandala_scheduling'), false) and not coalesce(has_role('admin'), false)
     and lower(btrim(coalesce(old.contact_email, ''))) is distinct from lower(btrim(coalesce(auth.jwt() ->> 'email', '-'))) then
    raise exception 'You can only change the count of your own groups.';
  end if;
  return new;
end $$;
revoke all on function public.guard_wa_group_count() from public, anon, authenticated;

drop trigger if exists wa_groups_guard_count on public.wa_groups;
create trigger wa_groups_guard_count before update of members on public.wa_groups for each row execute function public.guard_wa_group_count();

update public.wa_groups set state = 'closed', updated_at = now()
 where group_type = 'Mandala' and state = 'active' and request_id is null and started_on is null;

commit;

notify pgrst, 'reload schema';

-- The result: 25 closed and 0 running on staging right after the import, and the guard is there.
select count(*) filter (where state = 'closed') as mandala_closed, count(*) filter (where state = 'active' and request_id is null) as old_ones_still_running,
       exists (select 1 from pg_trigger where tgname = 'wa_groups_guard_count') as guard_on
  from public.wa_groups where group_type = 'Mandala';

-- ROLLBACK (remove the dashes and run). The closed groups are opened again only if you also run the last line.
-- drop trigger if exists wa_groups_guard_count on public.wa_groups;
-- drop function if exists public.guard_wa_group_count();
-- drop function if exists public.mandala_program_choices();
-- update public.wa_groups set state = 'active' where group_type = 'Mandala' and state = 'closed' and request_id is null and started_on is null;
