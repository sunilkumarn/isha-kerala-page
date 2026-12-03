-- Open program request form at /request: visitors (not signed in) can raise a request.
-- Run once in the Supabase SQL editor (staging first).
--
-- What visitors get:
--   * read: the active programs that centres may raise (program_setup); cities and venues are already readable
--   * insert: a new request, only as "Submitted", unassigned, and only for a program centres may raise
-- What they do NOT get: reading, editing or deleting any request, or anything in request_history.

-- 1. Programs shown on the public form
drop policy if exists "public can read requestable programs" on public.program_setup;
create policy "public can read requestable programs"
  on public.program_setup
  for select
  to anon
  using (active and centre_requestable);

grant select on public.program_setup to anon;

-- 2. New requests from the public form
drop policy if exists "public can raise requests" on public.requests;
create policy "public can raise requests"
  on public.requests
  for insert
  to anon
  with check (
    status = 'Submitted'
    and teacher_id is null
    and created_by is null
    and exists (
      select 1 from public.program_setup p
      where p.name = requests.program_name
        and p.active
        and p.centre_requestable
    )
  );

grant insert on public.requests to anon;
