-- 205: Boarding points get a list of their own, for each centre. They are no longer looked up among the venues.
-- Run on STAGING first, then production. Safe to run more than once: the starting list is made only while the list is empty,
-- so what is edited or removed later in Settings > Boarding points is never brought back.
-- What it does:
--   1. The list (boarding_points). Everyone may read the active ones (the public request form offers them too); only the scheduling team and admins change it.
--   2. A confirmed trip's boarding point joins its centre's list by itself. A name already there only gets what is missing
--      (Malayalam, map link) and the date of its latest trip; nothing typed in Settings is overwritten.
--   3. The starting list: the venues that earlier trips on the website used, and the boarding points typed on confirmed trip requests.
-- No venue, session or request is changed.

begin;

create table if not exists public.boarding_points (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  address text,
  name_ml text,
  map_url text,
  last_used date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists boarding_points_city_name on public.boarding_points (city_id, lower(name));

alter table public.boarding_points enable row level security;
revoke all on public.boarding_points from anon, authenticated;
grant select on public.boarding_points to anon, authenticated;
grant insert, update on public.boarding_points to authenticated;
drop policy if exists boarding_points_read on public.boarding_points;
drop policy if exists boarding_points_add on public.boarding_points;
drop policy if exists boarding_points_change on public.boarding_points;
create policy boarding_points_read on public.boarding_points for select to anon, authenticated using (active or has_role('scheduling') or has_role('admin'));
create policy boarding_points_add on public.boarding_points for insert to authenticated with check (has_role('scheduling') or has_role('admin'));
create policy boarding_points_change on public.boarding_points for update to authenticated
  using (has_role('scheduling') or has_role('admin')) with check (has_role('scheduling') or has_role('admin'));

-- Adds one boarding point, or fills in what the list does not have yet. Text without a Malayalam letter is not a Malayalam name.
create or replace function public.keep_boarding_point(p_city uuid, p_name text, p_address text, p_ml text, p_map text, p_used date)
returns void language plpgsql security definer set search_path = public as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  ml text := case when p_ml ~ '[\u0D00-\u0D7F]' then btrim(p_ml) end;
  mp text := case when btrim(p_map) ~* '^https?://' then btrim(p_map) end;
begin
  if p_city is null or nm = '' then return; end if;
  insert into boarding_points as b (city_id, name, address, name_ml, map_url, last_used)
  values (p_city, nm, nullif(btrim(p_address), ''), ml, mp, p_used)
  on conflict (city_id, lower(name)) do update set
    address = coalesce(b.address, excluded.address), name_ml = coalesce(b.name_ml, excluded.name_ml),
    map_url = coalesce(b.map_url, excluded.map_url), last_used = greatest(b.last_used, excluded.last_used);
end $$;

-- The map link of a trip request: the one saved with the boarding point, or for older requests the one typed on the form.
create or replace function public.boarding_map_of(d jsonb)
returns text language sql immutable set search_path = public as $$
  select case when d ? 'boardingMap' then d->>'boardingMap' else d#>>'{form,visit,vm}' end
$$;

create or replace function public.request_boarding_point()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('Awaiting Web Update', 'Web updated') and btrim(coalesce(new.details->>'boarding', '')) <> '' then
    perform keep_boarding_point(new.city_id, new.details->>'boarding', null, new.details->>'boardingMl', boarding_map_of(new.details), new.start_date);
  end if;
  return null;
end $$;
drop trigger if exists request_boarding_point on public.requests;
create trigger request_boarding_point after insert or update of status, details, start_date, city_id on public.requests
  for each row execute function public.request_boarding_point();

revoke all on function public.keep_boarding_point(uuid, text, text, text, text, date), public.boarding_map_of(jsonb), public.request_boarding_point() from public, anon, authenticated;

-- The starting list. Test entries are left out.
do $$ begin
  if not exists (select 1 from public.boarding_points) then
    perform public.keep_boarding_point(x.city_id, x.name, x.address, x.name_ml, x.google_maps_url, x.used)
      from (select v.city_id, v.name, v.address, v.name_ml, v.google_maps_url, max(s.start_date)::date as used
              from public.venues v join public.sessions s on s.venue_id = v.id join public.programs p on p.id = s.program_id
             where p.name ~* '\mvisit\M|shivaratri at isha' and v.name !~* '\mtest\M'
             group by v.id order by used desc) x;
    perform public.keep_boarding_point(r.city_id, r.details->>'boarding', null, r.details->>'boardingMl', public.boarding_map_of(r.details), r.start_date::date)
      from (select * from public.requests order by start_date desc nulls last) r
     where r.status in ('Awaiting Web Update', 'Web updated') and coalesce(r.details->>'boarding', '') !~* '\mtest\M';
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- Result: the list, by centre.
select c.name as centre, b.name as boarding_point, b.address, b.name_ml as malayalam, b.map_url is not null as has_map, b.last_used
  from public.boarding_points b join public.cities c on c.id = b.city_id where b.active order by c.name, b.last_used desc;
