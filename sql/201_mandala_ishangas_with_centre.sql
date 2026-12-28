-- 201: mandala_ishangas() also returns each Ishanga's centre, so Mandala Home can show it beside the name and search by it.
-- Run by hand, on staging first. Safe to run more than once. It changes no rows.
--
-- The list for "Supporting Ishangas": id, name and capabilities as before, plus centre (the name of teachers.centre_id's centre, null when
-- none is set). Only for Mandala Scheduling and admin; no phone or email is given. A function that returns one more column has to be dropped and made
-- again: nothing else in the database is touched.

begin;

drop function if exists public.mandala_ishangas();
create function public.mandala_ishangas() returns table (id uuid, name text, capabilities text[], centre text)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('admin'), false)) then raise exception 'Not allowed.'; end if;
  return query select t.id, t.name::text, t.capabilities::text[], c.name::text
    from teachers t left join cities c on c.id = t.centre_id
   where coalesce(t.active, true) order by t.name;
end $$;
revoke all on function public.mandala_ishangas() from public, anon;
grant execute on function public.mandala_ishangas() to authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- The result: returns_centre is true; with_centre is how many active Ishangas have a centre (65 of 113 on staging on 28 Dec 2026).
select pg_get_function_result('public.mandala_ishangas()'::regprocedure) like '%centre%' as returns_centre,
       (select count(*) from public.teachers where coalesce(active, true)) as ishangas,
       (select count(*) from public.teachers where coalesce(active, true) and centre_id is not null) as with_centre;
