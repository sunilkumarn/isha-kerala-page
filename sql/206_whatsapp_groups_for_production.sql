-- 206: WhatsApp groups and Mandala Home, for PRODUCTION. Staging already has all of this, so it is not needed there.
--
-- The files that made these parts on staging were run by hand and never saved in the project. This is the same thing, written from what staging
-- has on 2026-12-29 (sql/export_whatsapp_groups_from_staging.sql). It takes the place of the lost files AND of 193, 194, 198, 200 and 201:
-- do not run those five on production. 199 is not needed either (the groups are imported with the right centre). 196 stays optional.
--
-- Safe to run more than once: tables are made only when missing, settings and kinds already there are kept, and no request, centre, person or
-- group is changed. It stops, and changes nothing, if one of the function names below is already used by something with other results.
-- After it: the groups themselves (a separate file, not in the project because it holds the group links).

begin;

create table if not exists public.wa_group_kinds (
  name text not null,
  sort integer default 0 not null,
  constraint wa_group_kinds_pkey PRIMARY KEY (name)
);

create table if not exists public.wa_settings (
  key text not null,
  value jsonb not null,
  constraint wa_settings_pkey PRIMARY KEY (key)
);

create table if not exists public.wa_groups (
  id uuid default gen_random_uuid() not null,
  name text not null,
  group_type text not null,
  kind text,
  district text,
  centre text,
  language text,
  members integer default 0 not null,
  link text,
  contact_email text,
  request_id uuid,
  started_on date,
  state text default 'active'::text not null,
  merge_into uuid,
  merged_on date,
  counted_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  city_id uuid,
  welcome_sent_at timestamp with time zone,
  constraint wa_groups_pkey PRIMARY KEY (id),
  constraint wa_groups_group_type_check CHECK ((group_type = ANY (ARRAY['Meditators'::text, 'Potential Meditators'::text, 'Volunteers'::text, 'Mandala'::text]))),
  constraint wa_groups_language_check CHECK (((language IS NULL) OR (language = ANY (ARRAY['Malayalam'::text, 'English'::text, 'Bilingual'::text])))),
  constraint wa_groups_members_check CHECK ((members >= 0)),
  constraint wa_groups_name_check CHECK ((char_length(btrim(name)) > 0)),
  constraint wa_groups_state_check CHECK ((state = ANY (ARRAY['active'::text, 'merged'::text, 'closed'::text]))),
  constraint wa_groups_city_id_fkey FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL,
  constraint wa_groups_merge_into_fkey FOREIGN KEY (merge_into) REFERENCES wa_groups(id) ON DELETE SET NULL,
  constraint wa_groups_request_id_fkey FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE SET NULL
);

create table if not exists public.wa_group_counts (
  id uuid default gen_random_uuid() not null,
  group_id uuid not null,
  members integer not null,
  counted_on date default CURRENT_DATE not null,
  by_name text,
  created_at timestamp with time zone default now() not null,
  constraint wa_group_counts_pkey PRIMARY KEY (id),
  constraint wa_group_counts_members_check CHECK ((members >= 0)),
  constraint wa_group_counts_group_id_fkey FOREIGN KEY (group_id) REFERENCES wa_groups(id) ON DELETE CASCADE
);

-- The supporting Ishangas of a mandala.
create table if not exists public.request_supporters (
  request_id uuid not null references public.requests(id) on delete cascade,
  teacher_id uuid not null references public.teachers(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (request_id, teacher_id)
);

create index if not exists wa_group_counts_group_idx ON public.wa_group_counts USING btree (group_id, created_at DESC);
create index if not exists wa_groups_city_idx ON public.wa_groups USING btree (city_id);
create index if not exists wa_groups_contact_idx ON public.wa_groups USING btree (lower(contact_email));
create index if not exists wa_groups_request_idx ON public.wa_groups USING btree (request_id);
create index if not exists wa_groups_type_idx ON public.wa_groups USING btree (group_type);

alter table public.wa_group_kinds enable row level security;
alter table public.wa_settings enable row level security;
alter table public.wa_groups enable row level security;
alter table public.wa_group_counts enable row level security;
alter table public.request_supporters enable row level security;
revoke all on public.wa_group_kinds, public.wa_settings, public.wa_groups, public.wa_group_counts, public.request_supporters from anon;
grant select, insert, update, delete on public.wa_group_kinds, public.wa_settings, public.wa_groups, public.wa_group_counts, public.request_supporters to authenticated, service_role;

-- The signed-in person's own centres, as text; none for someone who is not active. Kept as it is where it already exists.
do $do$ begin
  if to_regprocedure('public.my_centre_ids()') is null then
    create function public.my_centre_ids() returns text[] language sql stable security definer set search_path to 'public' as $f$
      select coalesce((select u.centre_ids::text[] from app_users u where lower(btrim(u.email)) = lower(btrim(auth.jwt() ->> 'email')) and u.active limit 1), '{}'::text[])
    $f$;
    revoke all on function public.my_centre_ids() from public, anon;
    grant execute on function public.my_centre_ids() to authenticated, service_role;
  end if;
end $do$;

CREATE OR REPLACE FUNCTION public.group_contacts(p_city uuid DEFAULT NULL::uuid)
 RETURNS TABLE(email text, full_name text, phone text, centre_ids text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (has_role('admin') or has_role('mandala_scheduling')) then raise exception 'Not allowed.'; end if;
  return query
    select u.email, u.full_name, u.phone, u.centre_ids::text[]
    from public.app_users u
    where u.active and 'requester' = any(u.roles) and (p_city is null or p_city::text = any (u.centre_ids::text[]))
    order by u.full_name;
end $function$;

CREATE OR REPLACE FUNCTION public.mandala_programs()
 RETURNS TABLE(id uuid, program_name text, centre text, start_date date, end_date date, main_id uuid, main_name text, supporter_ids uuid[], supporter_names text[], offerings text[], place text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (has_role('admin') or has_role('mandala_scheduling')) then raise exception 'Not allowed.'; end if;
  return query
  select r.id, r.program_name, c.name, r.start_date, r.end_date, r.teacher_id, t.name,
         coalesce((select array_agg(s.teacher_id order by st.name) from public.request_supporters s join public.teachers st on st.id = s.teacher_id where s.request_id = r.id), '{}'::uuid[]),
         coalesce((select array_agg(st.name order by st.name) from public.request_supporters s join public.teachers st on st.id = s.teacher_id where s.request_id = r.id), '{}'::text[]),
         coalesce((select array_agg(o) from jsonb_array_elements_text(case when jsonb_typeof(r.details -> 'offerings') = 'array' then r.details -> 'offerings' else '[]'::jsonb end) o), '{}'::text[]),
         nullif(btrim(r.details -> 'temple' ->> 'tn'), '')
  from public.requests r
  left join public.cities c on c.id = r.city_id
  left join public.teachers t on t.id = r.teacher_id
  where r.status not in ('Cancelled', 'Postponed', 'Archived')
    and r.end_date >= current_date - 90
    and exists (
      select 1 from public.wa_settings s, jsonb_array_elements(s.value) rule
      where s.key = 'mandala_programs'
        and ((jsonb_typeof(rule) = 'string' and rule #>> '{}' = r.program_name)
          or (jsonb_typeof(rule) = 'object' and rule ->> 'program' = r.program_name
              and (coalesce(rule ->> 'offering', '') = ''
                   or (jsonb_typeof(r.details -> 'offerings') = 'array' and r.details -> 'offerings' ? (rule ->> 'offering')))))
    );
end $function$;

CREATE OR REPLACE FUNCTION public.mandala_confirmed_programs()
 RETURNS TABLE(id uuid, program_name text, centre text, start_date date, end_date date, main_id uuid, main_name text, supporter_ids uuid[], supporter_names text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.id, p.program_name::text, p.centre::text, p.start_date, p.end_date, p.main_id, p.main_name::text, p.supporter_ids::uuid[], p.supporter_names::text[]
    from mandala_programs() p join requests r on r.id = p.id
   where r.status in ('Awaiting Web Update', 'Web updated')
$function$;

CREATE OR REPLACE FUNCTION public.mandala_ishangas()
 RETURNS TABLE(id uuid, name text, capabilities text[], centre text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('admin'), false)) then raise exception 'Not allowed.'; end if;
  return query select t.id, t.name::text, t.capabilities::text[], c.name::text
    from teachers t left join cities c on c.id = t.centre_id
   where coalesce(t.active, true) order by t.name;
end $function$;

CREATE OR REPLACE FUNCTION public.mandala_program_choices()
 RETURNS TABLE(name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('admin'), false)) then raise exception 'Not allowed.'; end if;
  return query select ps.name from program_setup ps where ps.active order by ps.sort_order nulls last, ps.name;
end $function$;

CREATE OR REPLACE FUNCTION public.set_group_count(p_group uuid, p_members integer, p_by text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g public.wa_groups;
begin
  if p_members is null or p_members < 0 then raise exception 'The count must be zero or more.'; end if;
  select * into g from public.wa_groups where id = p_group;
  if not found then raise exception 'No such group.'; end if;
  if not (has_role('admin') or has_role('mandala_scheduling') or has_role('communication')
          or (has_role('requester') and g.city_id is not null and g.city_id::text = any (public.my_centre_ids()))) then
    raise exception 'You are not allowed to change this group.';
  end if;
  if g.members = p_members and g.counted_at is not null then return; end if;
  insert into public.wa_group_counts (group_id, members, by_name) values (p_group, p_members, p_by);
  update public.wa_groups set members = p_members, counted_at = now(), updated_at = now() where id = p_group;
end $function$;

CREATE OR REPLACE FUNCTION public.set_request_supporters(p_request uuid, p_teachers uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (has_role('admin') or has_role('mandala_scheduling')) then raise exception 'Not allowed.'; end if;
  delete from public.request_supporters where request_id = p_request;
  insert into public.request_supporters (request_id, teacher_id)
    select p_request, x from unnest(coalesce(p_teachers, '{}'::uuid[])) as x
    where x <> coalesce((select teacher_id from public.requests where id = p_request), '00000000-0000-0000-0000-000000000000'::uuid)
    on conflict do nothing;
end $function$;

CREATE OR REPLACE FUNCTION public.guard_wa_group_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- auth.uid() is empty in the SQL editor and for the service key: those are not limited.
  if auth.uid() is null or new.members is not distinct from old.members then return new; end if;
  if coalesce(has_role('admin'), false) or coalesce(has_role('mandala_scheduling'), false) or coalesce(has_role('communication'), false) then
    return new;
  end if;
  if coalesce(has_role('requester'), false) and exists (
    select 1 from app_users u
     where lower(btrim(u.email)) = lower(btrim(auth.jwt() ->> 'email')) and u.active
       and old.city_id::text = any (u.centre_ids::text[])) then
    return new;
  end if;
  raise exception 'You can only change the count of the groups of your own centres.';
end $function$;

revoke all on function public.group_contacts(uuid) from public, anon;
grant execute on function public.group_contacts(uuid) to authenticated, service_role;
revoke all on function public.mandala_programs() from public, anon;
grant execute on function public.mandala_programs() to authenticated, service_role;
revoke all on function public.mandala_confirmed_programs() from public, anon;
grant execute on function public.mandala_confirmed_programs() to authenticated, service_role;
revoke all on function public.mandala_ishangas() from public, anon;
grant execute on function public.mandala_ishangas() to authenticated, service_role;
revoke all on function public.mandala_program_choices() from public, anon;
grant execute on function public.mandala_program_choices() to authenticated, service_role;
revoke all on function public.set_group_count(uuid, integer, text) from public, anon;
grant execute on function public.set_group_count(uuid, integer, text) to authenticated, service_role;
revoke all on function public.set_request_supporters(uuid, uuid[]) from public, anon;
grant execute on function public.set_request_supporters(uuid, uuid[]) to authenticated, service_role;
revoke all on function public.guard_wa_group_count() from public, anon, authenticated;
grant execute on function public.guard_wa_group_count() to service_role;

drop trigger if exists wa_groups_guard_count on public.wa_groups;
create trigger wa_groups_guard_count before update of members on public.wa_groups for each row execute function public.guard_wa_group_count();

drop policy if exists centre_people_mandala_read on public.centre_people;
create policy centre_people_mandala_read on public.centre_people as permissive for select to authenticated using (has_role('mandala_scheduling'::text));
drop policy if exists request_supporters_read on public.request_supporters;
create policy request_supporters_read on public.request_supporters as permissive for select to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text) OR has_role('scheduling'::text) OR has_role('hatha_scheduling'::text) OR has_role('web_update'::text)));
drop policy if exists wa_group_counts_read on public.wa_group_counts;
create policy wa_group_counts_read on public.wa_group_counts as permissive for select to authenticated using ((EXISTS ( SELECT 1
   FROM wa_groups g
  WHERE (g.id = wa_group_counts.group_id))));
drop policy if exists wa_group_kinds_read on public.wa_group_kinds;
create policy wa_group_kinds_read on public.wa_group_kinds as permissive for select to authenticated using (true);
drop policy if exists wa_group_kinds_write on public.wa_group_kinds;
create policy wa_group_kinds_write on public.wa_group_kinds as permissive for all to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text))) with check ((has_role('admin'::text) OR has_role('mandala_scheduling'::text)));
drop policy if exists wa_groups_delete on public.wa_groups;
create policy wa_groups_delete on public.wa_groups as permissive for delete to authenticated using (has_role('admin'::text));
drop policy if exists wa_groups_insert on public.wa_groups;
create policy wa_groups_insert on public.wa_groups as permissive for insert to authenticated with check ((has_role('admin'::text) OR has_role('mandala_scheduling'::text)));
drop policy if exists wa_groups_read on public.wa_groups;
create policy wa_groups_read on public.wa_groups as permissive for select to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text) OR has_role('communication'::text) OR (has_role('requester'::text) AND (city_id IS NOT NULL) AND ((city_id)::text = ANY (my_centre_ids())))));
drop policy if exists wa_groups_update on public.wa_groups;
create policy wa_groups_update on public.wa_groups as permissive for update to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text))) with check ((has_role('admin'::text) OR has_role('mandala_scheduling'::text)));
drop policy if exists wa_settings_read on public.wa_settings;
create policy wa_settings_read on public.wa_settings as permissive for select to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text)));
drop policy if exists wa_settings_write on public.wa_settings;
create policy wa_settings_write on public.wa_settings as permissive for all to authenticated using ((has_role('admin'::text) OR has_role('mandala_scheduling'::text))) with check ((has_role('admin'::text) OR has_role('mandala_scheduling'::text)));

-- The kinds of groups and the Mandala settings, as on staging. All can be changed in the app.
insert into public.wa_group_kinds (name, sort) values ('Rudraksha Deeksha', 1), ('Free Yoga', 2), ('Isha Life / Updates', 3), ('Other', 9) on conflict (name) do nothing;
insert into public.wa_settings (key, value) values
  ('mandala_programs', '[{"days":40,"name":"IE {centre} {month} Mandala","program":"Inner Engineering"},{"days":21,"keep":true,"name":"{centre} mandala {month}","program":"Temple offerings","offering":"Rudraksha Diksha"}]'::jsonb),
  ('window_days', '10'::jsonb),
  ('welcome_template', '"Namaskaram,\n{program} in {centre} ends on {end}. Please create the 40-day group \"{group}\".\nMain Ishanga: {main}\nSupporting Ishangas: {supporters}\nThe contacts file is attached. Please add everyone from it."'::jsonb)
on conflict (key) do nothing;

commit;

notify pgrst, 'reload schema';

-- Result: 5 rows, all true.
select 'tables' as what, count(*) = 5 as ok from pg_class where relnamespace = 'public'::regnamespace and relrowsecurity and relname in ('wa_groups', 'wa_group_counts', 'wa_group_kinds', 'wa_settings', 'request_supporters')
union all select 'functions', count(distinct proname) = 9 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('my_centre_ids', 'group_contacts', 'mandala_programs', 'mandala_confirmed_programs', 'mandala_ishangas', 'mandala_program_choices', 'set_group_count', 'set_request_supporters', 'guard_wa_group_count')
union all select 'rules', count(*) = 11 from pg_policies where schemaname = 'public' and policyname in ('centre_people_mandala_read', 'request_supporters_read', 'wa_group_counts_read', 'wa_group_kinds_read', 'wa_group_kinds_write', 'wa_groups_delete', 'wa_groups_insert', 'wa_groups_read', 'wa_groups_update', 'wa_settings_read', 'wa_settings_write')
union all select 'count guard', exists (select 1 from pg_trigger where tgname = 'wa_groups_guard_count')
union all select 'settings', count(*) = 3 from public.wa_settings where key in ('mandala_programs', 'window_days', 'welcome_template');
