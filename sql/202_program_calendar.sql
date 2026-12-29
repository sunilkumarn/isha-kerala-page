-- 202: Program calendar. App edits on the Ishanga calendar, volunteers, organisation, travel days, and one history of every change.
-- Run on STAGING first, then production. Safe to run more than once. Nothing here changes any existing plan, sheet entry or request.
-- Before it is run, the calendars work exactly as they do now.
--
-- What it adds:
--   volunteers                      the pool under People: name and phone only, no login, no email
--   calendar_programs               one row per program edited or added in the app (label, dates, place, organisation), which its Ishangas' plans,
--                                   its sheet days and its volunteers belong to; also holds the organisation of a centre request (request_id)
--   calendar_program_volunteers     the volunteers on a program
--   ishanga_calendar_history        every change to an Ishanga's or a volunteer's day, from the sheet or the app; never edited, never deleted
--   plan_labels                     allow_volunteers, travel_days
--   ishanga_calendar_entries        edited_in_app, edited_by (a name), edited_at, program_id, organisation
--   teacher_plans                   program_id, organisation
--   calendar_save, calendar_remove, calendar_follow_sheet   each saves one change from the edit sheet in one go, or not at all
-- The functions that save run with the person's own rights, so the existing rules on teacher_plans and the sheet entries still decide.

begin;

-- 1. Volunteers -------------------------------------------------------------------------------------------------------------------------
create table if not exists public.volunteers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> ''),
  phone      text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Plan label settings ----------------------------------------------------------------------------------------------------------------
alter table public.plan_labels add column if not exists allow_volunteers boolean not null default false;
alter table public.plan_labels add column if not exists travel_days smallint not null default 1;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.plan_labels'::regclass and conname = 'plan_labels_travel_days_range') then
    alter table public.plan_labels add constraint plan_labels_travel_days_range check (travel_days between 0 and 14);
  end if;
end $$;

-- 3. The program and its volunteers -----------------------------------------------------------------------------------------------------
create table if not exists public.calendar_programs (
  id              uuid primary key default gen_random_uuid(),
  label_id        uuid references public.plan_labels(id),
  title           text not null default '',          -- the sheet's own text, for a program that matches no plan label
  start_date      date not null,
  end_date        date not null,
  place           text not null default '',
  organisation    text not null default '',
  status          text not null default 'Planned' check (status in ('Planned', 'Confirmed')),
  request_id      uuid unique references public.requests(id) on delete cascade,
  created_by_name text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists calendar_programs_dates_idx on public.calendar_programs (start_date, end_date);

create table if not exists public.calendar_program_volunteers (
  program_id    uuid not null references public.calendar_programs(id) on delete cascade,
  volunteer_id  uuid not null references public.volunteers(id),
  added_by_name text,
  added_at      timestamptz not null default now(),
  primary key (program_id, volunteer_id)
);
create index if not exists calendar_program_volunteers_who_idx on public.calendar_program_volunteers (volunteer_id);

-- 4. Marks on the two tables that hold an Ishanga's days --------------------------------------------------------------------------------
alter table public.ishanga_calendar_entries add column if not exists edited_in_app boolean not null default false;
alter table public.ishanga_calendar_entries add column if not exists edited_by text;
alter table public.ishanga_calendar_entries add column if not exists edited_at timestamptz;
alter table public.ishanga_calendar_entries add column if not exists organisation text not null default '';
alter table public.ishanga_calendar_entries add column if not exists program_id uuid references public.calendar_programs(id) on delete set null;
alter table public.teacher_plans add column if not exists organisation text not null default '';
alter table public.teacher_plans add column if not exists program_id uuid references public.calendar_programs(id) on delete set null;
create index if not exists ishanga_calendar_entries_program_idx on public.ishanga_calendar_entries (program_id) where program_id is not null;
create index if not exists teacher_plans_program_idx on public.teacher_plans (program_id) where program_id is not null;

-- 5. History ----------------------------------------------------------------------------------------------------------------------------
-- No foreign keys on the people: the log stays when a person is removed. Exactly one of teacher_id and volunteer_id is set, or neither for a
-- change to a request's own organisation. kind 'follow' is "Use the sheet again".
create table if not exists public.ishanga_calendar_history (
  id               bigint generated always as identity primary key,
  at               timestamptz not null default now(),
  teacher_id       uuid,
  volunteer_id     uuid,
  program_id       uuid,
  entry_date       date not null,
  kind             text not null check (kind in ('added', 'changed', 'removed', 'follow')),
  source           text not null check (source in ('sheet', 'app')),
  by_name          text not null,
  old_program      text not null default '',
  new_program      text not null default '',
  old_place        text not null default '',
  new_place        text not null default '',
  old_organisation text not null default '',
  new_organisation text not null default ''
);
create index if not exists ishanga_calendar_history_who_idx on public.ishanga_calendar_history (teacher_id, entry_date, at desc);
create index if not exists ishanga_calendar_history_program_idx on public.ishanga_calendar_history (program_id, at desc);

-- The person's name, never their email.
create or replace function public.calendar_actor() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select coalesce(nullif(btrim(p.full_name), ''), initcap(btrim(regexp_replace(split_part(u.email, '@', 1), '[._-]+', ' ', 'g'))))
       from auth.users u left join public.app_users p on lower(p.email) = lower(u.email) where u.id = auth.uid()),
    'Someone');
$$;

-- One line per day that differs between what was and what is, for one person. A null start means there was, or is, nothing.
create or replace function public.calendar_log_days(p_teacher uuid, p_volunteer uuid, p_program uuid, p_source text,
  o_start date, o_end date, o_prog text, o_place text, o_org text, n_start date, n_end date, n_prog text, n_place text, n_org text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.ishanga_calendar_history (teacher_id, volunteer_id, program_id, entry_date, kind, source, by_name,
    old_program, new_program, old_place, new_place, old_organisation, new_organisation)
  select p_teacher, p_volunteer, p_program, coalesce(o.d, n.d),
    case when o.d is null then 'added' when n.d is null then 'removed' else 'changed' end, p_source, public.calendar_actor(),
    case when o.d is null then '' else coalesce(o_prog, '') end, case when n.d is null then '' else coalesce(n_prog, '') end,
    case when o.d is null then '' else coalesce(o_place, '') end, case when n.d is null then '' else coalesce(n_place, '') end,
    case when o.d is null then '' else coalesce(o_org, '') end, case when n.d is null then '' else coalesce(n_org, '') end
  from (select generate_series(o_start::timestamp, least(o_end, o_start + 400)::timestamp, interval '1 day')::date as d) o
  full join (select generate_series(n_start::timestamp, least(n_end, n_start + 400)::timestamp, interval '1 day')::date as d) n on n.d = o.d
  where o.d is null or n.d is null
     or (coalesce(o_prog, ''), coalesce(o_place, ''), coalesce(o_org, '')) is distinct from (coalesce(n_prog, ''), coalesce(n_place, ''), coalesce(n_org, ''));
$$;

create or replace function public.calendar_program_name(p_label uuid, p_title text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select label from public.plan_labels where id = p_label), p_title, '');
$$;

-- The sheet's days. A row left blank by an app edit counts as no program, so blanking is "removed" and filling again is "added".
create or replace function public.calendar_entry_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  had boolean := false; has boolean := false; src text; pid uuid;
begin
  if tg_op <> 'INSERT' then had := btrim(old.program_text) <> '' or btrim(old.place_text) <> ''; end if;
  if tg_op <> 'DELETE' then has := btrim(new.program_text) <> '' or btrim(new.place_text) <> ''; end if;
  if tg_op = 'UPDATE' and old.edited_in_app and not new.edited_in_app and old.program_text = new.program_text and old.place_text = new.place_text then
    insert into public.ishanga_calendar_history (teacher_id, program_id, entry_date, kind, source, by_name, old_program, new_program, old_place, new_place, old_organisation, new_organisation)
    values (new.teacher_id, old.program_id, new.entry_date, 'follow', 'app', public.calendar_actor(), old.program_text, new.program_text, old.place_text, new.place_text, old.organisation, new.organisation);
    return null;
  end if;
  -- The sync only ever writes rows that are not marked; a change to the organisation alone is always the app's.
  if tg_op = 'DELETE' then src := case when old.edited_in_app then 'app' else 'sheet' end; pid := old.program_id;
  elsif new.edited_in_app or (tg_op = 'UPDATE' and old.program_text = new.program_text and old.place_text = new.place_text) then src := 'app'; pid := new.program_id;
  else src := 'sheet'; pid := new.program_id; end if;
  if tg_op = 'DELETE' then
    perform calendar_log_days(old.teacher_id, null, pid, src, case when had then old.entry_date end, old.entry_date, old.program_text, old.place_text, old.organisation, null, null, null, null, null);
  elsif tg_op = 'INSERT' then
    perform calendar_log_days(new.teacher_id, null, pid, src, null, null, null, null, null, case when has then new.entry_date end, new.entry_date, new.program_text, new.place_text, new.organisation);
  else
    perform calendar_log_days(new.teacher_id, null, coalesce(pid, old.program_id), src,
      case when had then old.entry_date end, old.entry_date, old.program_text, old.place_text, old.organisation,
      case when has then new.entry_date end, new.entry_date, new.program_text, new.place_text, new.organisation);
  end if;
  return null;
end $$;
drop trigger if exists calendar_entry_history on public.ishanga_calendar_entries;
create trigger calendar_entry_history after insert or update or delete on public.ishanga_calendar_entries for each row execute function public.calendar_entry_history();

-- An app edit wins: a sync that read the row before it was edited cannot overwrite it. "Use the sheet again" changes the mark only, so it passes.
create or replace function public.calendar_entry_keep() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if old.edited_in_app and not new.edited_in_app and (old.program_text, old.place_text) is distinct from (new.program_text, new.place_text) then return null; end if;
  return new;
end $$;
drop trigger if exists calendar_entry_keep on public.ishanga_calendar_entries;
create trigger calendar_entry_keep before update on public.ishanga_calendar_entries for each row execute function public.calendar_entry_keep();

-- The app's own plans: one row covers several days, so each day is logged. Also logs the Satsang calendar and a plan a request replaces.
create or replace function public.calendar_plan_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare op text; np text;
begin
  if tg_op <> 'INSERT' then op := calendar_program_name(old.label_id, 'Planned'); end if;
  if tg_op <> 'DELETE' then np := calendar_program_name(new.label_id, 'Planned'); end if;
  if tg_op = 'UPDATE' and old.teacher_id = new.teacher_id then
    perform calendar_log_days(new.teacher_id, null, coalesce(new.program_id, old.program_id), 'app',
      old.start_date, coalesce(old.end_date, old.start_date), op, old.place, old.organisation, new.start_date, coalesce(new.end_date, new.start_date), np, new.place, new.organisation);
    return null;
  end if;
  if tg_op <> 'INSERT' then
    perform calendar_log_days(old.teacher_id, null, old.program_id, 'app', old.start_date, coalesce(old.end_date, old.start_date), op, old.place, old.organisation, null, null, null, null, null);
  end if;
  if tg_op <> 'DELETE' then
    perform calendar_log_days(new.teacher_id, null, new.program_id, 'app', null, null, null, null, null, new.start_date, coalesce(new.end_date, new.start_date), np, new.place, new.organisation);
  end if;
  return null;
end $$;
drop trigger if exists calendar_plan_history on public.teacher_plans;
create trigger calendar_plan_history after insert or update or delete on public.teacher_plans for each row execute function public.calendar_plan_history();

-- Volunteers: put on or taken off a program, and moved with it. A request's organisation has no person, so its days carry none.
create or replace function public.calendar_volunteer_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.calendar_programs;
begin
  select * into p from public.calendar_programs where id = case when tg_op = 'DELETE' then old.program_id else new.program_id end;
  if not found then return null; end if;
  if tg_op = 'DELETE' then
    perform calendar_log_days(null, old.volunteer_id, p.id, 'app', p.start_date, p.end_date, calendar_program_name(p.label_id, p.title), p.place, p.organisation, null, null, null, null, null);
  else
    perform calendar_log_days(null, new.volunteer_id, p.id, 'app', null, null, null, null, null, p.start_date, p.end_date, calendar_program_name(p.label_id, p.title), p.place, p.organisation);
  end if;
  return null;
end $$;
drop trigger if exists calendar_volunteer_history on public.calendar_program_volunteers;
create trigger calendar_volunteer_history after insert or delete on public.calendar_program_volunteers for each row execute function public.calendar_volunteer_history();

create or replace function public.calendar_program_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v uuid; op text; np text := calendar_program_name(new.label_id, new.title);
begin
  if tg_op = 'UPDATE' then
    op := calendar_program_name(old.label_id, old.title);
    for v in select volunteer_id from public.calendar_program_volunteers where program_id = new.id loop
      perform calendar_log_days(null, v, new.id, 'app', old.start_date, old.end_date, op, old.place, old.organisation, new.start_date, new.end_date, np, new.place, new.organisation);
    end loop;
  end if;
  if new.request_id is not null and (case when tg_op = 'UPDATE' then old.organisation else '' end) <> new.organisation then
    perform calendar_log_days(null, null, new.id, 'app', new.start_date, new.end_date, np, new.place, case when tg_op = 'UPDATE' then old.organisation else '' end,
      new.start_date, new.end_date, np, new.place, new.organisation);
  end if;
  return null;
end $$;
drop trigger if exists calendar_program_history on public.calendar_programs;
create trigger calendar_program_history after insert or update on public.calendar_programs for each row execute function public.calendar_program_history();

-- 6. Who may read and write -------------------------------------------------------------------------------------------------------------
alter table public.volunteers enable row level security;
alter table public.calendar_programs enable row level security;
alter table public.calendar_program_volunteers enable row level security;
alter table public.ishanga_calendar_history enable row level security;
revoke all on public.volunteers, public.calendar_programs, public.calendar_program_volunteers, public.ishanga_calendar_history from anon, authenticated;
grant select, insert, update on public.volunteers to authenticated;                      -- deactivated, never deleted
grant select, insert, update, delete on public.calendar_programs, public.calendar_program_volunteers to authenticated;
grant select on public.ishanga_calendar_history to authenticated;                        -- only the triggers write it

do $$ declare t text; begin
  foreach t in array array['volunteers', 'calendar_programs', 'calendar_program_volunteers'] loop
    execute format('drop policy if exists sched_all on public.%I', t);
    execute format('create policy sched_all on public.%I for all to authenticated using (has_role(''scheduling'') or has_role(''admin'')) with check (has_role(''scheduling'') or has_role(''admin''))', t);
  end loop;
end $$;
drop policy if exists sched_read on public.ishanga_calendar_history;
create policy sched_read on public.ishanga_calendar_history for select to authenticated using (has_role('scheduling') or has_role('admin'));

-- An app edit can name a centre the sheet never has. The scheduling team may add that centre's own name to the place list (never change one).
drop policy if exists sched_add_centre on public.ishanga_calendar_place_map;
create policy sched_add_centre on public.ishanga_calendar_place_map for insert to authenticated
  with check (has_role('scheduling') and kind = 'centre' and exists (select 1 from public.cities c where c.id = city_id and c.name = place_text));

-- 7. Saving from the edit sheet ---------------------------------------------------------------------------------------------------------
-- p: { program_id, request_id, label_id, title, start, end, place, organisation, status,
--      volunteers: [id] or null (leave as they are),
--      place_map: { place_key, place_text, city_id } or null,
--      entries: [{ teacher_id, entry_date, program_text, place_text, edited }],   sheet days; edited false only links the row to the program
--      blanks:  [{ teacher_id, entry_date }],                                      sheet days taken off
--      plans:   [{ id or null, teacher_id, start, end, place }],                    app plans to change or add
--      drop_plans: [id] }
create or replace function public.calendar_save(p jsonb) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  pid uuid := nullif(p->>'program_id', '')::uuid; rid uuid := nullif(p->>'request_id', '')::uuid;
  org text := btrim(coalesce(p->>'organisation', '')); who text := public.calendar_actor(); x jsonb; n int;
begin
  if not (has_role('scheduling') or has_role('admin')) then raise exception 'Only the scheduling team can change the calendar.'; end if;
  if rid is not null and pid is null then select id into pid from calendar_programs where request_id = rid; end if;

  if jsonb_typeof(p->'volunteers') = 'array' and pid is not null then
    delete from calendar_program_volunteers where program_id = pid and not (p->'volunteers' ? volunteer_id::text);
  end if;
  if pid is null then
    insert into calendar_programs (label_id, title, start_date, end_date, place, organisation, status, request_id, created_by_name)
    values (nullif(p->>'label_id', '')::uuid, coalesce(p->>'title', ''), (p->>'start')::date, (p->>'end')::date, coalesce(p->>'place', ''), org, coalesce(p->>'status', 'Planned'), rid, who)
    returning id into pid;
  else
    update calendar_programs set label_id = nullif(p->>'label_id', '')::uuid, title = coalesce(p->>'title', ''), start_date = (p->>'start')::date, end_date = (p->>'end')::date,
      place = coalesce(p->>'place', ''), organisation = org, status = coalesce(p->>'status', 'Planned'), updated_at = now() where id = pid;
    if not found then raise exception 'This program was removed by someone else. Reload the page.'; end if;
  end if;
  if jsonb_typeof(p->'volunteers') = 'array' then
    insert into calendar_program_volunteers (program_id, volunteer_id, added_by_name)
    select pid, v::uuid, who from jsonb_array_elements_text(p->'volunteers') v on conflict do nothing;
  end if;

  if jsonb_typeof(p->'place_map') = 'object' then
    insert into ishanga_calendar_place_map (place_key, place_text, kind, city_id)
    values (p->'place_map'->>'place_key', p->'place_map'->>'place_text', 'centre', (p->'place_map'->>'city_id')::uuid) on conflict (place_key) do nothing;
  end if;

  for x in select * from jsonb_array_elements(coalesce(p->'drop_plans', '[]')) loop
    delete from teacher_plans where id = (x#>>'{}')::uuid;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'plans', '[]')) loop
    if nullif(x->>'id', '') is null then
      insert into teacher_plans (teacher_id, label_id, start_date, end_date, place, status, days, program_id, organisation)
      values ((x->>'teacher_id')::uuid, nullif(p->>'label_id', '')::uuid, (x->>'start')::date, (x->>'end')::date, nullif(p->>'place', ''), coalesce(p->>'status', 'Planned'), (x->>'end')::date - (x->>'start')::date + 1, pid, org);
    else
      update teacher_plans set label_id = nullif(p->>'label_id', '')::uuid, start_date = (x->>'start')::date, end_date = (x->>'end')::date, place = nullif(p->>'place', ''),
        status = coalesce(p->>'status', 'Planned'), days = (x->>'end')::date - (x->>'start')::date + 1, program_id = pid, organisation = org
      where id = (x->>'id')::uuid and teacher_id = (x->>'teacher_id')::uuid;
      get diagnostics n = row_count;
      if n = 0 then raise exception 'One of these plans was changed by someone else. Reload the page.'; end if;
    end if;
  end loop;

  update ishanga_calendar_entries e set program_text = '', place_text = '', organisation = '', edited_in_app = true, edited_by = who, edited_at = now(), program_id = pid
    from jsonb_array_elements(coalesce(p->'blanks', '[]')) b
    where e.teacher_id = (b->>'teacher_id')::uuid and e.entry_date = (b->>'entry_date')::date;
  update ishanga_calendar_entries e set organisation = org, program_id = pid
    from jsonb_array_elements(coalesce(p->'entries', '[]')) b
    where not (b->>'edited')::boolean and e.teacher_id = (b->>'teacher_id')::uuid and e.entry_date = (b->>'entry_date')::date;
  insert into ishanga_calendar_entries (teacher_id, entry_date, program_text, place_text, organisation, edited_in_app, edited_by, edited_at, program_id)
    select (b->>'teacher_id')::uuid, (b->>'entry_date')::date, coalesce(b->>'program_text', ''), coalesce(b->>'place_text', ''), org, true, who, now(), pid
    from jsonb_array_elements(coalesce(p->'entries', '[]')) b where (b->>'edited')::boolean
    on conflict (teacher_id, entry_date) do update set program_text = excluded.program_text, place_text = excluded.place_text, organisation = excluded.organisation,
      edited_in_app = true, edited_by = excluded.edited_by, edited_at = excluded.edited_at, program_id = excluded.program_id;
  return pid;
end $$;

-- Remove a whole program: sheet days are left blank and marked, so the next sync does not bring them back.
-- p: { program_id or null, blanks: [{ teacher_id, entry_date }], drop_plans: [id] }
create or replace function public.calendar_remove(p jsonb) returns void
language plpgsql security invoker set search_path = public, pg_temp as $$
declare pid uuid := nullif(p->>'program_id', '')::uuid; who text := public.calendar_actor();
begin
  if not (has_role('scheduling') or has_role('admin')) then raise exception 'Only the scheduling team can change the calendar.'; end if;
  if exists (select 1 from calendar_programs where id = pid and request_id is not null) then raise exception 'This program comes from a request. Cancel the request instead.'; end if;
  update ishanga_calendar_entries e set program_text = '', place_text = '', organisation = '', edited_in_app = true, edited_by = who, edited_at = now()
    from jsonb_array_elements(coalesce(p->'blanks', '[]')) b
    where e.teacher_id = (b->>'teacher_id')::uuid and e.entry_date = (b->>'entry_date')::date;
  delete from teacher_plans where id in (select v::uuid from jsonb_array_elements_text(coalesce(p->'drop_plans', '[]')) v);
  if pid is not null then
    delete from calendar_program_volunteers where program_id = pid;
    delete from calendar_programs where id = pid;
  end if;
end $$;

-- "Use the sheet again": the days stay as they are until the next sync, which then writes what the sheet says.
create or replace function public.calendar_follow_sheet(p jsonb) returns integer
language plpgsql security invoker set search_path = public, pg_temp as $$
declare n int;
begin
  if not (has_role('scheduling') or has_role('admin')) then raise exception 'Only the scheduling team can change the calendar.'; end if;
  update ishanga_calendar_entries e set edited_in_app = false, edited_by = public.calendar_actor(), edited_at = now()
    from jsonb_array_elements(p) b
    where e.edited_in_app and e.teacher_id = (b->>'teacher_id')::uuid and e.entry_date = (b->>'entry_date')::date;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.calendar_actor(), public.calendar_program_name(uuid, text),
  public.calendar_log_days(uuid, uuid, uuid, text, date, date, text, text, text, date, date, text, text, text),
  public.calendar_entry_history(), public.calendar_plan_history(), public.calendar_volunteer_history(), public.calendar_program_history() from public, anon, authenticated;
grant execute on function public.calendar_actor() to authenticated;
revoke all on function public.calendar_save(jsonb), public.calendar_remove(jsonb), public.calendar_follow_sheet(jsonb) from public, anon;
grant execute on function public.calendar_save(jsonb), public.calendar_remove(jsonb), public.calendar_follow_sheet(jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Result: 5 rows, all true.
select 'volunteers' as what, to_regclass('public.volunteers') is not null as ok
union all select 'calendar_programs', to_regclass('public.calendar_programs') is not null
union all select 'history', to_regclass('public.ishanga_calendar_history') is not null
union all select 'plan label settings', count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'plan_labels' and column_name in ('allow_volunteers', 'travel_days')
union all select 'triggers', count(*) = 5 from pg_trigger where tgname in ('calendar_entry_history', 'calendar_entry_keep', 'calendar_plan_history', 'calendar_volunteer_history', 'calendar_program_history');
