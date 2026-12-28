-- 191: Hatha Scheduling alone sees and changes only the Hatha programs' requests. Run by hand, on staging first. Safe to run more than once.
--
-- BEFORE YOU RUN IT: a read-only check. It changes nothing. Run these two on their own first.
--
--   -- a) the programs that count as Hatha. Expected: Hatha Yoga, and its (Private institution) row.
--   select name, active, capabilities from public.program_setup
--    where exists (select 1 from unnest(capabilities) c where lower(btrim(c)) = 'hatha teacher') order by name;
--
--   -- b) the people this limits, with ALL their roles. Someone here who also has web_update, communication, a creative role or requester
--   --    will see only Hatha requests in that work too. Give them scheduling, or remove hatha_scheduling, if that is not wanted.
--   select full_name, roles from public.app_users
--    where active and 'hatha_scheduling' = any(roles) and not ('scheduling' = any(roles)) and not ('admin' = any(roles)) order by full_name;
--
-- WHO: a person with hatha_scheduling and neither scheduling nor admin (hatha_only()). has_role counts an admin as every role.
-- WHICH PROGRAMS: the ones whose capabilities in Program setup include "Hatha teacher", the list the app's teacher picker goes by. No program
-- is named here, so a Hatha program added in Settings counts at once. The app's isHathaProgram (lib/scheduling.ts) is the same rule.
--
-- WHAT IT DOES
--   1. Adds "restrictive" rules on requests, request_history, request_ishangas, request_sessions and request_message_changes. They narrow
--      what the rules already there allow, for these people only. No existing rule is changed or dropped.
--   2. Cancel, change venue, boarding or contact, and the like run with their own rights and skip those rules, so a guard on requests
--      refuses a change to another program's request there too.
--   3. hatha_busy_elsewhere: which teachers are taken by another program's request on given dates, so nobody is booked twice. It gives
--      the person and the dates only, never the program or the centre.
-- No data is changed.

begin;

create or replace function public.hatha_only() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce(has_role('hatha_scheduling') and not has_role('scheduling') and not has_role('admin'), false)
$$;

-- The program's own row decides; a private institution program with no row of its own follows its base program.
create or replace function public.is_hatha_program(p_program text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((
    select exists (select 1 from unnest(ps.capabilities) c where lower(btrim(c)) = 'hatha teacher')
      from program_setup ps
     where ps.name in (p_program, regexp_replace(p_program, '\s*\(Private institution\)\s*$', '', 'i'))
     order by (ps.name = p_program) desc
     limit 1), false)
$$;

create or replace function public.is_hatha_request(p_request uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select is_hatha_program(r.program_name) from requests r where r.id = p_request), false)
$$;

revoke all on function public.hatha_only(), public.is_hatha_program(text), public.is_hatha_request(uuid) from public, anon;
grant execute on function public.hatha_only(), public.is_hatha_program(text), public.is_hatha_request(uuid) to authenticated, service_role;

-- 1. Reading and writing. (select hatha_only()) is worked out once for a whole read, so everyone else's lists are as quick as before.
drop policy if exists requests_hatha_only on public.requests;
create policy requests_hatha_only on public.requests as restrictive for all to authenticated
  using ((select not public.hatha_only()) or public.is_hatha_program(program_name))
  with check ((select not public.hatha_only()) or public.is_hatha_program(program_name));

drop policy if exists request_history_hatha_only on public.request_history;
create policy request_history_hatha_only on public.request_history as restrictive for all to authenticated
  using ((select not public.hatha_only()) or public.is_hatha_request(request_id))
  with check ((select not public.hatha_only()) or public.is_hatha_request(request_id));

drop policy if exists request_ishangas_hatha_only on public.request_ishangas;
create policy request_ishangas_hatha_only on public.request_ishangas as restrictive for all to authenticated
  using ((select not public.hatha_only()) or public.is_hatha_request(request_id))
  with check ((select not public.hatha_only()) or public.is_hatha_request(request_id));

drop policy if exists request_sessions_hatha_only on public.request_sessions;
create policy request_sessions_hatha_only on public.request_sessions as restrictive for all to authenticated
  using ((select not public.hatha_only()) or public.is_hatha_request(request_id))
  with check ((select not public.hatha_only()) or public.is_hatha_request(request_id));

drop policy if exists request_message_changes_hatha_only on public.request_message_changes;
create policy request_message_changes_hatha_only on public.request_message_changes as restrictive for all to authenticated
  using ((select not public.hatha_only()) or public.is_hatha_request(request_id))
  with check ((select not public.hatha_only()) or public.is_hatha_request(request_id));

-- 2. The guard for functions that run with their own rights. A change another trigger makes (depth over 1) is not the person's own act:
--    cancelling a Hatha request still cancels what hangs on it.
create or replace function public.guard_hatha_only() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if pg_trigger_depth() = 1 and hatha_only()
     and not (is_hatha_program(old.program_name) and (tg_op = 'DELETE' or is_hatha_program(new.program_name))) then
    raise exception 'You can only change Hatha program requests';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_hatha_only() from public, anon, authenticated;

drop trigger if exists requests_guard_hatha_only on public.requests;
create trigger requests_guard_hatha_only
  before delete or update of status, program_name, city_id, start_date, end_date, language, teacher_id, venue_id, details on public.requests
  for each row execute function public.guard_hatha_only();

-- 3. Who is taken by another program. Empty for everyone else: they read the requests themselves.
create or replace function public.hatha_busy_elsewhere(p_from date, p_to date)
returns table (teacher_id uuid, start_date date, end_date date)
language sql stable security definer set search_path to 'public' as $$
  select distinct t.teacher_id, r.start_date, coalesce(r.end_date, r.start_date)
    from requests r
    cross join lateral (
      select r.teacher_id where r.teacher_id is not null
      union
      select x.teacher_id from request_ishangas x where x.request_id = r.id
    ) t(teacher_id)
   where (select hatha_only())
     and r.status in ('Submitted', 'Awaiting Web Update', 'Web updated')
     and r.start_date <= p_to and coalesce(r.end_date, r.start_date) >= p_from
     and not is_hatha_program(r.program_name)
$$;
revoke all on function public.hatha_busy_elsewhere(date, date) from public, anon;
grant execute on function public.hatha_busy_elsewhere(date, date) to authenticated;

commit;

notify pgrst, 'reload schema';

-- AFTER (read-only): five rules, all RESTRICTIVE.
-- select tablename, policyname, permissive from pg_policies where policyname like '%\_hatha\_only' order by 1;

-- ROLLBACK: puts everything back as it was before this file. Remove the dashes and run.
-- begin;
-- drop trigger if exists requests_guard_hatha_only on public.requests;
-- drop policy if exists requests_hatha_only on public.requests;
-- drop policy if exists request_history_hatha_only on public.request_history;
-- drop policy if exists request_ishangas_hatha_only on public.request_ishangas;
-- drop policy if exists request_sessions_hatha_only on public.request_sessions;
-- drop policy if exists request_message_changes_hatha_only on public.request_message_changes;
-- drop function if exists public.hatha_busy_elsewhere(date, date);
-- drop function if exists public.guard_hatha_only();
-- drop function if exists public.is_hatha_request(uuid);
-- drop function if exists public.is_hatha_program(text);
-- drop function if exists public.hatha_only();
-- commit;
-- notify pgrst, 'reload schema';
