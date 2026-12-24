-- 184: the communication coordinator (and admin) may READ each centre's coordinator, for "Send message" on the Communication page.
-- Run by hand, on staging first. Safe to run more than once.
--
-- The Communication page sends a request's announcement to the person who raised it (requests.details sender / senderPhone).
-- A request raised by the scheduling team has no sender, so it falls back to the centre's coordinator(s): centre_people rows with
-- kind 'coordinator' (Settings, Centres). Communication has not read centre_people until now, so this adds a select policy for it.
--
-- Read only, and only this: no new table or column; no write rights; existing policies are not touched; row level security is not
-- switched on or off (when it is off, this policy changes nothing).

begin;

drop policy if exists centre_people_comm_read on public.centre_people;
create policy centre_people_comm_read on public.centre_people for select to authenticated
  using (has_role('communication') or has_role('admin'));

commit;

-- Verification (read-only), after running:
-- select policyname, cmd from pg_policies where tablename = 'centre_people' order by policyname;   -- includes centre_people_comm_read, SELECT
-- select relrowsecurity from pg_class where relname = 'centre_people';                              -- unchanged by this file
