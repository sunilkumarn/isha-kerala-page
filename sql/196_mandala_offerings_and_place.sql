-- 196: mandala_confirmed_programs() also gives each program's offerings and place. Run by hand, on staging first, after sql/194 and after
-- mandala_programs() returns offerings and place (the "mandala by offering" file). Safe to run more than once. No data is changed.
--
-- Mandala Home then shows "Temple offerings: Rudraksha Diksha" instead of "Temple offerings", and the place where there is one. It works
-- without this file too. The function is dropped and made again because its columns change; who may call it stays the same.

begin;

drop function if exists public.mandala_confirmed_programs();
create function public.mandala_confirmed_programs()
returns table (id uuid, program_name text, centre text, start_date date, end_date date, main_id uuid, main_name text, supporter_ids uuid[], supporter_names text[], offerings jsonb, place text)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.program_name::text, p.centre::text, p.start_date, p.end_date, p.main_id, p.main_name::text, p.supporter_ids::uuid[], p.supporter_names::text[], to_jsonb(p.offerings), p.place::text
    from mandala_programs() p join requests r on r.id = p.id
   where r.status in ('Awaiting Web Update', 'Web updated')
$$;
revoke all on function public.mandala_confirmed_programs() from public, anon;
grant execute on function public.mandala_confirmed_programs() to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- The result: one row, both true.
select pg_get_function_result('public.mandala_confirmed_programs()'::regprocedure) like '%offerings jsonb, place text%' as has_offerings_and_place,
       has_function_privilege('authenticated', 'public.mandala_confirmed_programs()', 'execute') as ready;

-- ROLLBACK: drop function if exists public.mandala_confirmed_programs(); then run sql/194_mandala_confirmed_programs.sql again.
