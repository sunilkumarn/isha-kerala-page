-- 194: Mandala Home works from confirmed requests only. Run by hand, on staging first, after sql/190_whatsapp_groups.sql. Safe to run more
-- than once. It adds one function; mandala_programs() is not changed, and no data is changed.
--
-- mandala_programs() also gives requests that are not confirmed yet (Submitted). mandala_confirmed_programs() gives the same rows without
-- them: only Awaiting Web Update and Web updated. Mandala Scheduling cannot read a request's status, so the app cannot do this itself.
-- Who may call it is checked by mandala_programs() (Mandala Scheduling and admin).

begin;

create or replace function public.mandala_confirmed_programs()
returns table (id uuid, program_name text, centre text, start_date date, end_date date, main_id uuid, main_name text, supporter_ids uuid[], supporter_names text[])
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.program_name::text, p.centre::text, p.start_date, p.end_date, p.main_id, p.main_name::text, p.supporter_ids::uuid[], p.supporter_names::text[]
    from mandala_programs() p join requests r on r.id = p.id
   where r.status in ('Awaiting Web Update', 'Web updated')
$$;
revoke all on function public.mandala_confirmed_programs() from public, anon;
grant execute on function public.mandala_confirmed_programs() to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- The result: one row, true.
select has_function_privilege('authenticated', 'public.mandala_confirmed_programs()', 'execute') as ready;

-- ROLLBACK: drop function if exists public.mandala_confirmed_programs();
