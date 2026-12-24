-- 186: the Website admin role. Run by hand, on staging first. Safe to run more than once.
--
-- Until now ANY signed-in person (a centre coordinator, the creative team) could change website programs, website sessions and their
-- images, because only signing in was checked. These now need the new role website_admin. has_role counts an admin as every role, so an
-- admin can do all of this too.
--
--   1. programs: adding, changing and deleting need website_admin. delete_website_program refuses one that is still in use.
--   2. sessions: the same, and a session that a request published can only be changed through its request.
--   3. request_sessions: a website admin may read it, to know which sessions belong to a request.
--   4. volunteering_interests: reading, changing and deleting need website_admin. Sending the public form is not touched.
--   5. set_city_image: a website admin may change a centre's picture and nothing else about the centre.
--   6. The program_images and city_images folders: uploading, replacing and deleting need website_admin.
--
-- No existing rule is dropped. "Restrictive" rules narrow whatever is already there, so public reading stays exactly as it is.
-- Publishing a request keeps working because it runs with its own rights (security definer); the script checks that first and stops,
-- changing nothing, if any function that writes these tables does not.

begin;

do $$
declare bad text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and not p.prosecdef
    and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(only\s+)?(public\.)?(programs|sessions|volunteering_interests)\M';
  if bad is not null then
    raise exception 'Stopped, nothing changed: these functions are not security definer and write programs, sessions or volunteering_interests: %', bad;
  end if;
  select string_agg(c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('programs', 'sessions', 'request_sessions', 'volunteering_interests') and not c.relrowsecurity;
  if bad is not null then
    raise exception 'Stopped, nothing changed: row level security is off on: %', bad;
  end if;
end $$;

-- 1. programs
drop policy if exists programs_web_insert on public.programs;
drop policy if exists programs_web_update on public.programs;
drop policy if exists programs_web_delete on public.programs;
drop policy if exists programs_only_web_insert on public.programs;
drop policy if exists programs_only_web_update on public.programs;
drop policy if exists programs_only_web_delete on public.programs;
create policy programs_web_insert on public.programs for insert to authenticated with check (has_role('website_admin'));
create policy programs_web_update on public.programs for update to authenticated using (has_role('website_admin')) with check (has_role('website_admin'));
create policy programs_web_delete on public.programs for delete to authenticated using (has_role('website_admin'));
create policy programs_only_web_insert on public.programs as restrictive for insert to anon, authenticated with check (has_role('website_admin'));
create policy programs_only_web_update on public.programs as restrictive for update to anon, authenticated using (has_role('website_admin')) with check (has_role('website_admin'));
create policy programs_only_web_delete on public.programs as restrictive for delete to anon, authenticated using (has_role('website_admin'));

create or replace function public.delete_website_program(p_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare n int;
begin
  if not has_role('website_admin') then raise exception 'Only a website admin can delete a website program.'; end if;
  select count(*) into n from sessions where program_id = p_id;
  if n > 0 then raise exception 'This program has % website session(s), past ones included. It cannot be deleted.', n; end if;
  if exists (select 1 from programs where parent_id = p_id) then raise exception 'Other programs are shown inside this one. Move them first.'; end if;
  if exists (select 1 from program_setup where program_id = p_id) then raise exception 'This program is linked in Program setup. Unlink it there first.'; end if;
  if exists (select 1 from creatives where program_id = p_id) then raise exception 'This program has creatives. It cannot be deleted.'; end if;
  delete from programs where id = p_id;
  if not found then raise exception 'This program no longer exists.'; end if;
end $function$;
revoke all on function public.delete_website_program(uuid) from public, anon;
grant execute on function public.delete_website_program(uuid) to authenticated;

-- 2 and 3. sessions, and which of them belong to a request
drop policy if exists request_sessions_web_read on public.request_sessions;
create policy request_sessions_web_read on public.request_sessions for select to authenticated using (has_role('website_admin'));

drop policy if exists sessions_web_insert on public.sessions;
drop policy if exists sessions_web_update on public.sessions;
drop policy if exists sessions_web_delete on public.sessions;
drop policy if exists sessions_only_web_insert on public.sessions;
drop policy if exists sessions_only_web_update on public.sessions;
drop policy if exists sessions_only_web_delete on public.sessions;
create policy sessions_web_insert on public.sessions for insert to authenticated with check (has_role('website_admin'));
create policy sessions_web_update on public.sessions for update to authenticated using (has_role('website_admin')) with check (has_role('website_admin'));
create policy sessions_web_delete on public.sessions for delete to authenticated using (has_role('website_admin'));
create policy sessions_only_web_insert on public.sessions as restrictive for insert to anon, authenticated with check (has_role('website_admin'));
create policy sessions_only_web_update on public.sessions as restrictive for update to anon, authenticated
  using (has_role('website_admin') and not exists (select 1 from public.request_sessions rs where rs.session_id = sessions.id))
  with check (has_role('website_admin'));
create policy sessions_only_web_delete on public.sessions as restrictive for delete to anon, authenticated
  using (has_role('website_admin') and not exists (select 1 from public.request_sessions rs where rs.session_id = sessions.id));

-- 4. volunteering_interests (names and phone numbers from the public form)
drop policy if exists volunteering_web_read on public.volunteering_interests;
drop policy if exists volunteering_web_update on public.volunteering_interests;
drop policy if exists volunteering_only_web_read on public.volunteering_interests;
drop policy if exists volunteering_only_web_update on public.volunteering_interests;
drop policy if exists volunteering_only_web_delete on public.volunteering_interests;
create policy volunteering_web_read on public.volunteering_interests for select to authenticated using (has_role('website_admin'));
create policy volunteering_web_update on public.volunteering_interests for update to authenticated using (has_role('website_admin')) with check (has_role('website_admin'));
create policy volunteering_only_web_read on public.volunteering_interests as restrictive for select to anon, authenticated using (has_role('website_admin'));
create policy volunteering_only_web_update on public.volunteering_interests as restrictive for update to anon, authenticated using (has_role('website_admin')) with check (has_role('website_admin'));
create policy volunteering_only_web_delete on public.volunteering_interests as restrictive for delete to anon, authenticated using (has_role('website_admin'));

-- 5. a centre's picture
create or replace function public.set_city_image(p_city uuid, p_url text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if not has_role('website_admin') then raise exception 'Only a website admin can change a centre picture.'; end if;
  if coalesce(p_url, '') !~ '^https://[^/]+/storage/v1/object/public/city_images/' then raise exception 'The picture must be one uploaded here.'; end if;
  update cities set image_url = p_url, updated_at = now() where id = p_city;
  if not found then raise exception 'This centre no longer exists.'; end if;
end $function$;
revoke all on function public.set_city_image(uuid, text) from public, anon;
grant execute on function public.set_city_image(uuid, text) to authenticated;

-- 6. the two image folders. "case" so has_role is asked for these two only; every other folder is as before.
drop policy if exists web_images_insert on storage.objects;
drop policy if exists web_images_update on storage.objects;
drop policy if exists web_images_delete on storage.objects;
drop policy if exists web_images_only_insert on storage.objects;
drop policy if exists web_images_only_update on storage.objects;
drop policy if exists web_images_only_delete on storage.objects;
create policy web_images_insert on storage.objects for insert to authenticated
  with check (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else false end);
create policy web_images_update on storage.objects for update to authenticated
  using (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else false end)
  with check (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else false end);
create policy web_images_delete on storage.objects for delete to authenticated
  using (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else false end);
create policy web_images_only_insert on storage.objects as restrictive for insert to anon, authenticated
  with check (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else true end);
create policy web_images_only_update on storage.objects as restrictive for update to anon, authenticated
  using (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else true end)
  with check (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else true end);
create policy web_images_only_delete on storage.objects as restrictive for delete to anon, authenticated
  using (case when bucket_id in ('program_images', 'city_images') then public.has_role('website_admin') else true end);

commit;
