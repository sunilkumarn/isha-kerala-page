-- 187: five request functions as production has them. For STAGING. Safe to run more than once.
--
-- Production already has all of this (its text was read from there on 2026-12-24), so it is not needed there; running it there changes nothing.
-- The files that made these changes were never saved in the repo, and staging was left with older versions.
--
--   request_reg_by (new on staging): who handles a request's registration. The scheduling team's choice on the request first, then the
--     centre's choice where the program lets the centre choose, then the program's default, else the Ashram.
--   cancel_request, change_request_venue, change_request_boarding, change_request_contacts: ask request_reg_by whether the web update
--     person must act, instead of looking only at the program's default.
--   adopt_typed_venue: saves a typed venue's name and address separately, in both languages, and fills in only what a venue already in
--     the list is missing.
-- No table, column, access rule or data is changed.

begin;

CREATE OR REPLACE FUNCTION public.request_reg_by(d jsonb, ps program_setup)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(
    case when d->>'schedBy' in ('Ashram','Centre') then d->>'schedBy' end,
    case when coalesce(ps.centre_can_choose, false) and d->>'regBy' in ('Ashram','Centre') then d->>'regBy' end,
    ps.conducted_by,
    'Ashram');
$function$;

CREATE OR REPLACE FUNCTION public.cancel_request(p_request uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r requests%rowtype; ps program_setup%rowtype; d jsonb; todo text[] := '{}'; told text[] := '{}'; web boolean; why text := btrim(coalesce(p_reason, ''));
begin
  select * into r from requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  if not (has_role('scheduling') or has_role('hatha_scheduling') or has_role('admin')
          or (has_role('web_update') and r.status in ('Awaiting Web Update','Web updated'))) then
    raise exception 'You are not allowed to cancel this program';
  end if;
  if r.status in ('Cancelled','Postponed','Archived') then raise exception 'This program is already closed'; end if;
  if why = '' then raise exception 'Give the reason for the cancellation'; end if;

  d := coalesce(r.details, '{}'::jsonb);
  select * into ps from program_setup where name = r.program_name;
  web := r.status = 'Web updated' and (request_reg_by(d, ps) = 'Ashram' or (request_reg_by(d, ps) = 'Per request' and (d ? 'webSubmittedAt')));
  if web then todo := array_append(todo, 'web'::text); told := array_append(told, 'web'::text); end if;
  if r.creative_state is not null then told := array_append(told, 'creative'::text); end if;
  if r.creative_state = 'Shared' and (r.status = 'Central' or regexp_replace(r.program_name, '\s*\(Private institution\)\s*$', '', 'i') in ('Inner Engineering','Monthly Satsang')) then told := array_append(told, 'comm'::text); end if;

  if d ? 'venueChange' and not (d->'venueChange' ? 'closedAt') then d := jsonb_set(d, '{venueChange}', (d->'venueChange') || jsonb_build_object('closedAt', now())); end if;
  if d ? 'contactChange' and not (d->'contactChange' ? 'closedAt') then d := jsonb_set(d, '{contactChange}', (d->'contactChange') || jsonb_build_object('closedAt', now())); end if;

  update requests set
    status = 'Cancelled',
    details = d || jsonb_build_object('cxReason', why)
                || jsonb_build_object('cancelChange', jsonb_build_object(
                     'at', now(), 'by', auth.jwt()->>'email', 'reason', why, 'from', r.status,
                     'needs', to_jsonb(todo), 'tell', to_jsonb(told), 'acks', '{}'::jsonb)),
    updated_at = now()
  where id = p_request;

  insert into request_history(request_id, by_email, action, changes)
  values (p_request, auth.jwt()->>'email', 'Status: ' || r.status || ' → Cancelled (' || why || ')', jsonb_build_object('needs', to_jsonb(told)));
end $function$;

CREATE OR REPLACE FUNCTION public.change_request_venue(p_request uuid, p_venue uuid, p_reason text, p_needs text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r requests%rowtype; v venues%rowtype; oldv venues%rowtype; ps program_setup%rowtype; fromname text; needs text[] := '{}'; web boolean;
begin
  if not (has_role('scheduling') or has_role('hatha_scheduling')) then raise exception 'You are not allowed to change the venue'; end if;
  select * into r from requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  if r.status not in ('Awaiting Web Update','Web updated') then raise exception 'The venue can be changed only after the request is confirmed'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give the reason for the venue change'; end if;
  select * into v from venues where id = p_venue;
  if not found then raise exception 'Venue not found'; end if;
  if v.city_id is distinct from r.city_id then raise exception 'The venue belongs to a different centre'; end if;
  if r.venue_id is not distinct from p_venue then raise exception 'That is already the venue'; end if;
  if coalesce(btrim(v.name_ml), '') = '' then raise exception 'Add the Malayalam name of this venue first (Settings, Venues)'; end if;

  select * into oldv from venues where id = r.venue_id;
  fromname := coalesce(oldv.name, nullif(btrim(r.details->>'venueText'), ''), 'not set');

  select * into ps from program_setup where name = r.program_name;
  web := r.status = 'Web updated' and (request_reg_by(coalesce(r.details, '{}'::jsonb), ps) = 'Ashram' or (request_reg_by(coalesce(r.details, '{}'::jsonb), ps) = 'Per request' and (coalesce(r.details, '{}'::jsonb) ? 'webSubmittedAt')));
  if web then needs := array_append(needs, 'web'::text); end if;
  if r.creative_state is not null then needs := array_append(needs, 'creative'::text); end if;
  if r.creative_state = 'Shared' and (r.status = 'Central' or regexp_replace(r.program_name, '\s*\(Private institution\)\s*$', '', 'i') in ('Inner Engineering','Monthly Satsang')) then needs := array_append(needs, 'comm'::text); end if;

  update requests set
    venue_id = p_venue,
    details = (coalesce(details, '{}'::jsonb) - 'venueText')
              || jsonb_build_object('pincode', coalesce(v.pincode, ''), 'map', coalesce(v.google_maps_url, ''))
              || jsonb_build_object('venueChange', jsonb_build_object(
                   'fromName', fromname, 'toName', v.name, 'at', now(), 'by', auth.jwt()->>'email',
                   'reason', btrim(p_reason), 'needs', to_jsonb(needs), 'acks', '{}'::jsonb)),
    updated_at = now()
  where id = p_request;

  -- No portal step: the listing moves now. With a portal step it moves when the web update person marks the portal updated.
  if not web then
    update sessions set venue_id = p_venue
     where id in (select session_id from request_sessions where request_id = p_request union select r.session_id where r.session_id is not null);
  end if;

  insert into request_history(request_id, by_email, action, changes)
  values (p_request, auth.jwt()->>'email', 'Venue changed', jsonb_build_object('from', fromname, 'to', v.name, 'reason', btrim(p_reason), 'needs', to_jsonb(needs)));
end $function$;

CREATE OR REPLACE FUNCTION public.change_request_boarding(p_request uuid, p_boarding text, p_boarding_ml text, p_map text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r requests%rowtype; ps program_setup%rowtype; fromname text; needs text[] := '{}'; web boolean; nb text := btrim(coalesce(p_boarding, ''));
begin
  if not (has_role('scheduling') or has_role('hatha_scheduling')) then raise exception 'You are not allowed to change the boarding point'; end if;
  select * into r from requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  if r.status not in ('Awaiting Web Update','Web updated') then raise exception 'The boarding point can be changed only after the request is confirmed'; end if;
  if r.program_name not in ('Ashram Visit','Temple visit','Maha Shivaratri at Isha') and not (coalesce(r.details, '{}'::jsonb) ? 'boarding') then
    raise exception 'This request has no boarding point';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give the reason for the change'; end if;
  if nb = '' then raise exception 'Give the boarding point'; end if;
  if btrim(coalesce(p_boarding_ml, '')) = '' then raise exception 'Give the boarding point in Malayalam'; end if;
  fromname := coalesce(nullif(btrim(r.details->>'boarding'), ''), 'not set');
  if lower(fromname) = lower(nb) and coalesce(r.details->>'boardingMl', '') = btrim(p_boarding_ml) then raise exception 'That is already the boarding point'; end if;

  select * into ps from program_setup where name = r.program_name;
  web := r.status = 'Web updated' and (request_reg_by(coalesce(r.details, '{}'::jsonb), ps) = 'Ashram' or (request_reg_by(coalesce(r.details, '{}'::jsonb), ps) = 'Per request' and (coalesce(r.details, '{}'::jsonb) ? 'webSubmittedAt')));
  if web then needs := array_append(needs, 'web'::text); end if;
  if r.creative_state is not null then needs := array_append(needs, 'creative'::text); end if;
  if r.creative_state = 'Shared' and (r.status = 'Central' or regexp_replace(r.program_name, '\s*\(Private institution\)\s*$', '', 'i') in ('Inner Engineering','Monthly Satsang')) then needs := array_append(needs, 'comm'::text); end if;

  update requests set
    details = (coalesce(details, '{}'::jsonb)
               || jsonb_build_object('boarding', nb, 'boardingMl', btrim(p_boarding_ml), 'boardingMap', coalesce(btrim(p_map), ''))
               || jsonb_build_object('venueChange', jsonb_build_object('kind', 'boarding', 'fromName', fromname, 'toName', nb, 'at', now(), 'by', auth.jwt()->>'email',
                    'reason', btrim(p_reason), 'needs', to_jsonb(needs), 'acks', '{}'::jsonb))),
    updated_at = now()
  where id = p_request;
  -- Keep the saved form in step so Edit request opens with the new boarding point.
  update requests set details = jsonb_set(details, '{form,visit}',
           coalesce(details#>'{form,visit}', '{}'::jsonb) || jsonb_build_object('vb', nb, 'vbm', btrim(p_boarding_ml), 'vm', coalesce(btrim(p_map), '')))
   where id = p_request and details#>'{form}' is not null;

  if not web then
    update sessions set boarding = nb
     where id in (select session_id from request_sessions where request_id = p_request union select r.session_id where r.session_id is not null);
  end if;
  insert into request_history(request_id, by_email, action, changes)
  values (p_request, auth.jwt()->>'email', 'Boarding point changed', jsonb_build_object('from', fromname, 'to', nb, 'reason', btrim(p_reason), 'needs', to_jsonb(needs)));
end $function$;

CREATE OR REPLACE FUNCTION public.change_request_contacts(p_request uuid, p_c1 text, p_c2 text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r requests%rowtype; ps program_setup%rowtype; d jsonb; old1 text; old2 text; n1 text; n2 text; needs text[] := '{}'; web boolean;
begin
  if not (has_role('scheduling') or has_role('hatha_scheduling')) then raise exception 'You are not allowed to change the enquiry contact'; end if;
  select * into r from requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  if r.status not in ('Awaiting Web Update','Web updated') then raise exception 'The enquiry contact can be changed only after the request is confirmed'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give the reason for the change'; end if;
  n1 := btrim(coalesce(p_c1, '')); n2 := btrim(coalesce(p_c2, ''));
  if n1 = '' then raise exception 'Enter the new contact number'; end if;
  if length(regexp_replace(n1, '\D', '', 'g')) not between 10 and 13 then raise exception 'Contact 1 is not a valid phone number'; end if;
  if n2 <> '' and length(regexp_replace(n2, '\D', '', 'g')) not between 10 and 13 then raise exception 'Contact 2 is not a valid phone number'; end if;
  d := coalesce(r.details, '{}'::jsonb);
  old1 := coalesce(d->>'contact1', ''); old2 := coalesce(d->>'contact2', '');
  if old1 = n1 and old2 = n2 then raise exception 'Those are already the contact numbers'; end if;

  select * into ps from program_setup where name = r.program_name;
  web := r.status = 'Web updated' and (request_reg_by(d, ps) = 'Ashram' or (request_reg_by(d, ps) = 'Per request' and (d ? 'webSubmittedAt')));
  if web then needs := array_append(needs, 'web'::text); end if;
  if r.creative_state is not null then needs := array_append(needs, 'creative'::text); end if;
  if r.creative_state = 'Shared' and (r.status = 'Central' or regexp_replace(r.program_name, '\s*\(Private institution\)\s*$', '', 'i') in ('Inner Engineering','Monthly Satsang')) then needs := array_append(needs, 'comm'::text); end if;

  update requests set
    details = d || jsonb_build_object('contact1', n1, 'contact2', n2)
                || jsonb_build_object('contactChange', jsonb_build_object(
                     'from1', old1, 'from2', old2, 'to1', n1, 'to2', n2, 'at', now(), 'by', auth.jwt()->>'email',
                     'reason', btrim(p_reason), 'needs', to_jsonb(needs), 'acks', '{}'::jsonb)),
    updated_at = now()
  where id = p_request;

  insert into request_history(request_id, by_email, action, changes)
  values (p_request, auth.jwt()->>'email', 'Contact changed',
          jsonb_build_object('from', btrim(old1 || ' ' || old2), 'to', btrim(n1 || ' ' || n2), 'reason', btrim(p_reason), 'needs', to_jsonb(needs)));
end $function$;

CREATE OR REPLACE FUNCTION public.adopt_typed_venue(p_request uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r requests%rowtype; vid uuid; txt text; pin text; adr text; mln text; aml text; legacy boolean;
begin
  if not (has_role('scheduling') or has_role('web_update')) then raise exception 'You are not allowed to do this'; end if;
  select * into r from requests where id = p_request;
  if not found then raise exception 'Request not found'; end if;
  if r.venue_id is not null then return r.venue_id; end if;
  txt := nullif(btrim(coalesce(r.details->>'venueText','')), '');
  if txt is null then return null; end if;
  pin := nullif(btrim(coalesce(r.details->>'pincode','')), '');
  adr := nullif(btrim(coalesce(r.details->>'venueAddress','')), '');
  mln := nullif(btrim(coalesce(r.details->>'venueMl','')), '');
  aml := nullif(btrim(coalesce(r.details->>'venueAddressMl','')), '');
  legacy := adr is null and aml is null;   -- requests made before the name and address were split keep the old behaviour
  select id into vid from venues where city_id = r.city_id and lower(name) = lower(txt) limit 1;
  if vid is null then
    insert into venues(name, slug, city_id, address, pincode, google_maps_url, name_ml, address_ml, ml_source)
    values (txt,
      coalesce(nullif(trim(both '-' from regexp_replace(lower(txt), '[^a-z0-9]+', '-', 'g')), ''), 'venue') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6),
      r.city_id, case when legacy then nullif(btrim(concat_ws(', ', txt, pin)), '') else adr end, pin, nullif(btrim(coalesce(r.details->>'map','')), ''),
      mln,
      case when legacy then mln else aml end,
      case when mln is not null then 'manual' else 'pending' end)
    returning id into vid;
  else
    -- The venue is already in the list: fill in only what it is missing, from what the centre typed.
    update venues v set
      address = case when btrim(coalesce(v.address, '')) = '' and adr is not null then adr else v.address end,
      pincode = case when btrim(coalesce(v.pincode, '')) = '' and pin is not null then pin else v.pincode end,
      google_maps_url = case when btrim(coalesce(v.google_maps_url, '')) = '' and nullif(btrim(coalesce(r.details->>'map','')), '') is not null then btrim(r.details->>'map') else v.google_maps_url end,
      name_ml = case when btrim(coalesce(v.name_ml, '')) = '' and mln is not null then mln else v.name_ml end,
      address_ml = case when btrim(coalesce(v.address_ml, '')) = '' and coalesce(case when legacy then mln else aml end, '') <> '' then case when legacy then mln else aml end else v.address_ml end
    where v.id = vid;
  end if;
  update requests set venue_id = vid, updated_at = now() where id = p_request;
  insert into request_history(request_id, by_email, action) values (p_request, auth.jwt()->>'email', 'Venue added to the venue list: ' || txt);
  return vid;
end $function$;

commit;
