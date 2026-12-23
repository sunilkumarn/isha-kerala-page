-- 178: contact rows come from data; Guru Pooja and Poornima split. Run by hand, on staging first. Safe to run more than once.
--
-- Until now the program types that share an enquiry number ("contact rows") were written into code twice: in the app and in two
-- database functions (contact_type_for_program reads a program's name, contact_type_of reads a contact's name). "Guru Pooja" and
-- "Guru Purnima" shared one row, "Guru Pooja and Poornima".
--
-- What it changes:
--   1. Two new columns, both a contact row's name or empty:
--        program_setup.contact_group: the contact row a program uses (Settings > Program setup). Empty: the centre default number.
--        contacts.contact_group:      the contact row a number belongs to (empty for a centre default number).
--      They are filled once, the first time this runs, from today's rules. "Inner Engineering" numbers named the way the Contacts
--      page names them ("Kollam - Inner Engineering") were missed by the old database rule; they are included now.
--   2. Guru Pooja: the row is renamed "Guru Pooja" (numbers kept), and only the Guru Pooja program uses it. Guru Purnima has no row,
--      so it uses the centre default for new requests and on the website. A centre's own "Guru Poornima" number (Ernakulam) becomes
--      its "Guru Pooja" number, as decided. Names are tidied to match: "Palakkad - Guru Pooja & Poornima" -> "Palakkad - Guru Pooja",
--      "Ernakulam - Guru Poornima" -> "Ernakulam - Guru Pooja".
--   3. The database functions read the columns instead of names: contact_type_for_program, contact_type_of, sync_request_phone,
--      the adopt_request_place trigger and save_type_contact (which now also refuses a contact row no program uses).
-- Not touched: requests and their stored contact numbers, sessions already published, every other table and the access rules.

begin;

-- 1. the columns, filled once from today's rules (only when the column is new, so a later choice in Settings is never overwritten)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_setup' and column_name = 'contact_group') then
    alter table public.program_setup add column contact_group text;
    update public.program_setup set contact_group = case
      when name ilike 'Inner Engineering%' then 'Inner Engineering'
      when name ilike 'Monthly Satsang%' then 'Satsang'
      when name ilike 'Hatha Yoga%' then 'Hatha Yoga'
      when name ilike 'Ashram Visit%' then 'Ashram Visit'
      when name ilike 'Free Yoga%' then 'Free Yoga'
      when name ilike 'Guru Pooja%' then 'Guru Pooja'          -- was "Guru Pooja and Poornima"; Guru Purnima now has no row
      when name ilike 'Isha Sangamam%' then 'Isha Sangamam'
      else null end;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contacts' and column_name = 'contact_group') then
    alter table public.contacts add column contact_group text;
    update public.contacts set contact_group = case
      when coalesce(is_center_specific, false) and place is null then null
      when name ~* 'free yoga' then 'Free Yoga'
      when name ~* 'guru\s*poo' then 'Guru Pooja'              -- the combined row and Ernakulam's Guru Poornima number
      when name ~* 'sangamam' then 'Isha Sangamam'
      when name ~* 'ashram visit|\mAV$' then 'Ashram Visit'
      when name ~* '(\mhatha|\mhata|\mhatat|\mHY\M|yogasanas)' then 'Hatha Yoga'
      when btrim(name) ~* '(^|[\s-])(IE|Inner Engineering)$' then 'Inner Engineering'
      when btrim(name) ~* 'satsang$' then 'Satsang'
      else null end;
    -- the names follow: "... Guru Pooja & Poornima", "... Guru Pooja and Poornima" and "... Guru Poornima" read "... Guru Pooja"
    update public.contacts
       set name = regexp_replace(name, 'Guru\s*Poo\w*(\s*(&|and)\s*Poo?rn?n?ima)?\s*$', 'Guru Pooja', 'i'), updated_at = now()
     where contact_group = 'Guru Pooja' and name !~* 'Guru Pooja$';
  end if;
end $$;

-- 2. the database functions read the columns

-- A request's program -> its contact row (null: the centre default). A request's program is a program_setup name, sometimes with
-- " (Private institution)" after it.
create or replace function public.contact_type_for_program(p text)
 returns text
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select nullif(btrim(ps.contact_group), '')
    from program_setup ps
   where ps.name = p or ps.name = regexp_replace(p, '\s*\(Private institution\)\s*$', '', 'i')
   order by (ps.name = p) desc
   limit 1
$function$;

-- A contact's name -> its contact row (kept for anything that still asks by name; the functions below use the column).
create or replace function public.contact_type_of(n text)
 returns text
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select c.contact_group from contacts c
   where lower(btrim(c.name)) = lower(btrim(n)) and c.contact_group is not null
   limit 1
$function$;

-- As before, matching the contact by its contact row instead of its name.
CREATE OR REPLACE FUNCTION public.sync_request_phone(p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d jsonb; n1 text; n2 text; ph text; pl text; r requests%rowtype; ty text;
begin
  select * into r from requests where id = p_request;
  if not found then return; end if;
  d := r.details;
  pl := nullif(btrim(coalesce(d->>'place', '')), '');
  n1 := btrim(coalesce(d->>'contact1', ''));
  n2 := btrim(coalesce(d->>'contact2', ''));
  if n1 <> '' then
    ph := case when n2 <> '' then n1 || ' & ' || n2 else n1 end;
  else
    ty := contact_type_for_program(r.program_name);
    if ty is not null then
      select c.phone into ph
        from contacts c
       where c.city_id = r.city_id and c.contact_group = ty and btrim(coalesce(c.phone, '')) <> ''
         and (c.place is null or lower(c.place) = lower(coalesce(pl, '')))
       order by (c.place is not null) desc,
                (select count(*) from sessions s where s.contact_id = c.id) desc, c.name
       limit 1;
    end if;
  end if;
  update sessions set contact_phone = ph, place = pl
   where id = (select session_id from requests where id = p_request)
      or id in (select session_id from request_sessions where request_id = p_request);
end $function$;

-- As before, matching and filling the contact row by the column.
CREATE OR REPLACE FUNCTION public.adopt_request_place()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pl text; n1 text; n2 text; ty text; cname text; ph text; gen text;
begin
  if new.status not in ('Awaiting Web Update', 'Web updated') then return new; end if;
  pl := nullif(btrim(coalesce(new.details->>'place', '')), '');
  if pl is null or length(pl) > 60 then return new; end if;
  insert into centre_towns(city_id, name, sort)
  select new.city_id, pl, 1000
   where not exists (select 1 from centre_towns t where t.city_id = new.city_id and norm_place_key(t.name) = norm_place_key(pl))
  on conflict (city_id, name) do nothing;
  n1 := btrim(coalesce(new.details->>'contact1', ''));
  n2 := btrim(coalesce(new.details->>'contact2', ''));
  ty := contact_type_for_program(new.program_name);
  if n1 <> '' and ty is not null then
    perform pg_advisory_xact_lock(hashtextextended(new.city_id::text || '|' || norm_place_key(pl) || '|' || ty, 0));
    select name into cname from cities where id = new.city_id;
    gen := cname || ' - ' || pl || ' - ' || ty;
    if not exists (
      select 1 from contacts c
       where c.city_id = new.city_id
         and norm_place_key(c.place) = norm_place_key(pl)
         and (c.contact_group = ty or lower(btrim(c.name)) = lower(gen))
    ) then
      ph := case when n2 <> '' then n1 || ' & ' || n2 else n1 end;
      insert into contacts(name, phone, city_id, place, is_center_specific, contact_group)
      values (gen, ph, new.city_id, pl, false, ty);
    end if;
  end if;
  return new;
end $function$;

-- As in 176 (one number per centre and contact row), plus: the contact row is stored, and only a row some program uses can be added.
CREATE OR REPLACE FUNCTION public.save_type_contact(p_city uuid, p_type text, p_id uuid, p_phone text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cname text; ph text; cid uuid; r record; nm text; dflt boolean := p_type = 'Centre default';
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
    if not dflt and not exists (select 1 from program_setup ps where btrim(ps.contact_group) = p_type) then
      raise exception 'No program uses a "%" number. Choose another program type.', p_type;
    end if;
    select name into cname from cities where id = p_city;
    nm := case when dflt then cname else cname || ' - ' || p_type end;
    if exists (select 1 from contacts c where c.city_id = p_city and c.place is null
               and (lower(btrim(c.name)) = lower(btrim(nm))
                    or (dflt and c.is_center_specific)
                    or (not dflt and c.contact_group = p_type))) then
      raise exception 'This centre already has a % number. Edit that one instead.', p_type;
    end if;
    insert into contacts(name, phone, city_id, is_center_specific, contact_group)
    values (nm, ph, p_city, dflt, case when dflt then null else p_type end)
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

-- What it did (read only): each program's contact row, then each contact row's numbers.
select 'program' as kind, name, coalesce(contact_group, '(centre default)') as contact_row from public.program_setup
union all
select 'number', name, coalesce(contact_group, case when is_center_specific then '(centre default)' else '(none)' end) from public.contacts
 where contact_group = 'Guru Pooja' or name ~* 'guru|poor|purn'
order by 1, 3, 2;
