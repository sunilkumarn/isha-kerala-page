-- 176: centre coordinator access. Run by hand, on staging first. Safe to run more than once.
--
-- What it changes (no new tables, no new columns):
--   1. venues, contacts and cities: "auth write all" and "auth delete ..." let ANY signed-in person (a centre coordinator, the creative
--      team, communication) add, change or delete any row. Writes now need the scheduling team (has_role is also true for an admin).
--      A centre coordinator may add and change (not delete) venues of their own centres only. Contacts still go through
--      save_type_contact, which already allows a coordinator only their own centres. Reading stays public, as the website needs it.
--   2. storage: anyone signed in could upload, replace or delete the public program and centre images. Now only the scheduling team
--      (and the creative coordinator for program images, as Program setup allows them). Reading stays public.
--   3. save_type_contact: refuses a second number for the same centre and program type (until now only the screen prevented it).
--
-- Before changing anything it checks that the functions which write these tables run with their own rights (security definer).
-- If one does not, the stricter rules would break it, so the script stops and changes nothing.

begin;

do $$
declare bad text;
begin
  select string_agg(p.proname, ', ' order by p.proname) into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and not p.prosecdef
    and p.proname in ('set_venue_ml', 'claim_venue_ml', 'save_venue_ml_suggestion', 'change_request_venue', 'change_request_venue_new',
                      'adopt_typed_venue', 'sync_venue_from_request', 'save_type_contact', 'sync_request_phone', 'change_request_contacts',
                      'save_centre_contacts', 'publish_request', 'my_centres', 'has_role');
  if bad is not null then
    raise exception 'Stopped, nothing changed: these functions are not security definer and write venues, contacts or cities: %', bad;
  end if;
end $$;

-- 1a. venues
drop policy if exists "auth write all" on public.venues;
drop policy if exists "auth delete venues" on public.venues;
drop policy if exists venues_team_write on public.venues;
drop policy if exists venues_centre_insert on public.venues;
drop policy if exists venues_centre_update on public.venues;
create policy venues_team_write on public.venues for all to authenticated
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'))
  with check (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'));
create policy venues_centre_insert on public.venues for insert to authenticated
  with check (has_role('requester') and city_id = any (my_centres()));
-- using: which rows they may change; with check: the changed row must still be one of their centres (no moving a venue to another centre).
create policy venues_centre_update on public.venues for update to authenticated
  using (has_role('requester') and city_id = any (my_centres()))
  with check (has_role('requester') and city_id = any (my_centres()));

-- 1b. contacts (a centre coordinator writes through save_type_contact only)
drop policy if exists "auth write all" on public.contacts;
drop policy if exists "auth delete contacts" on public.contacts;
drop policy if exists contacts_team_write on public.contacts;
create policy contacts_team_write on public.contacts for all to authenticated
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'))
  with check (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'));

-- 1c. cities (Settings, Centres is admin; communication changes its centre contacts through save_centre_contacts)
drop policy if exists "auth write all" on public.cities;
drop policy if exists "auth delete cities" on public.cities;
drop policy if exists cities_team_write on public.cities;
create policy cities_team_write on public.cities for all to authenticated
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'))
  with check (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'));

-- 2. storage: public images
drop policy if exists "auth upload city images" on storage.objects;
drop policy if exists "auth delete city images" on storage.objects;
drop policy if exists "auth upload program images" on storage.objects;
drop policy if exists "auth update program images" on storage.objects;
drop policy if exists "auth delete program images" on storage.objects;
drop policy if exists team_city_images_write on storage.objects;
drop policy if exists team_program_images_write on storage.objects;
create policy team_city_images_write on storage.objects for all to authenticated
  using (bucket_id = 'city_images' and (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update')))
  with check (bucket_id = 'city_images' and (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update')));
create policy team_program_images_write on storage.objects for all to authenticated
  using (bucket_id = 'program_images' and (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('creative_coordinator')))
  with check (bucket_id = 'program_images' and (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('creative_coordinator')));

-- 3. save_type_contact: as before, plus no second number for the same centre and type
CREATE OR REPLACE FUNCTION public.save_type_contact(p_city uuid, p_type text, p_id uuid, p_phone text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cname text; ph text; cid uuid; r record; nm text;
begin
  if not (has_role('scheduling') or has_role('hatha_scheduling') or has_role('admin')
          or (has_role('requester') and p_city = any (my_centres()))) then
    raise exception 'You are not allowed to change contacts for this centre';
  end if;
  ph := btrim(coalesce(p_phone, ''));
  if length(regexp_replace(split_part(ph, '&', 1), '\D', '', 'g')) < 10 then raise exception 'Enter a valid phone number'; end if;
  if p_id is not null then
    update contacts set phone = ph, updated_at = now() where id = p_id and city_id = p_city returning id into cid;
    if cid is null then raise exception 'Contact not found for this centre'; end if;
  else
    select name into cname from cities where id = p_city;
    nm := case when p_type = 'Centre default' then cname else cname || ' - ' || p_type end;
    if exists (select 1 from contacts c where c.city_id = p_city and c.place is null
               and (lower(btrim(c.name)) = lower(btrim(nm)) or (p_type = 'Centre default' and c.is_center_specific))) then
      raise exception 'This centre already has a % number. Edit that one instead.', p_type;
    end if;
    insert into contacts(name, phone, city_id, is_center_specific)
    values (nm, ph, p_city, p_type = 'Centre default')
    returning id into cid;
  end if;
  -- Requests of this centre and type that carry no number of their own follow the saved one.
  for r in select id from requests
            where city_id = p_city and status = 'Web updated'
              and btrim(coalesce(details->>'contact1', '')) = ''
              and contact_type_for_program(program_name) = p_type
  loop perform sync_request_phone(r.id); end loop;
end $function$;

commit;
