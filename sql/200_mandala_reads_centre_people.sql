-- 200: Mandala Scheduling may READ the people of each centre (Settings > Centres: the communication coordinators for Meditators and for
-- Potential meditators, and the centre coordinator; name and phone). The welcome message on Mandala Home is sent to one of them.
-- Run by hand, on staging first. Safe to run more than once.
--
-- Read only: no write rights. Existing policies are not touched; row level security is not switched on or off. Until it is run, Mandala
-- Scheduling sees only the coordinators who have a login.

begin;

drop policy if exists centre_people_mandala_read on public.centre_people;
create policy centre_people_mandala_read on public.centre_people for select to authenticated using (has_role('mandala_scheduling'));

commit;

-- The result: one row, centre_people_mandala_read, SELECT.
select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'centre_people' and policyname = 'centre_people_mandala_read';

-- ROLLBACK:
-- drop policy if exists centre_people_mandala_read on public.centre_people;
