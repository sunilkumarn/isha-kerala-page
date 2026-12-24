-- 169: Ishanga calendar sync (manual sync from the Google Sheet)
-- Creates 5 small tables and one column. Safe to run more than once.
-- Run on STAGING first, then production. Nothing here touches teacher_plans or plan_labels.
-- Ishanga ids are uuid (teachers.id). Access follows the existing has_role() rules.

-- 1) One row of settings: which sheet and tab, where the headings and data are, and the confirmed layout.
create table if not exists ishanga_calendar_settings (
  id boolean primary key default true check (id),
  sheet_id text,
  tab_name text not null default 'Ishanga Scheduler',
  names_row integer,
  subheader_row integer,
  first_data_row integer not null default 8,
  date_col text not null default 'A',
  structure_fingerprint text,
  confirmed_by_name text,
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into ishanga_calendar_settings (id) values (true) on conflict (id) do nothing;

-- 2) Which sheet column pair belongs to which Ishanga (teacher_id empty = ignore these columns).
create table if not exists ishanga_calendar_columns (
  first_col integer primary key check (first_col >= 1),
  heading text not null,
  teacher_id uuid references teachers(id) on delete set null
);

-- 3) Which sheet place belongs to which centre.
create table if not exists ishanga_calendar_place_map (
  place_key text primary key,
  place_text text not null,
  kind text not null check (kind in ('centre', 'not_a_centre', 'ignore')),
  city_id uuid references cities(id) on delete set null,
  constraint ishanga_place_map_city_only_for_centre check (kind = 'centre' or city_id is null)
);

-- 4) What the sheet says for each Ishanga and date (read-only reference, separate from teacher_plans).
create table if not exists ishanga_calendar_entries (
  teacher_id uuid not null references teachers(id) on delete cascade,
  entry_date date not null,
  program_text text not null default '',
  place_text text not null default '',
  synced_at timestamptz not null default now(),
  primary key (teacher_id, entry_date)
);
create index if not exists ishanga_calendar_entries_date_idx on ishanga_calendar_entries (entry_date);

-- 5) One line per sync or mapping confirmation (shows "Last sync: when, by whom, how many days changed").
create table if not exists ishanga_calendar_sync_log (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  by_name text not null,
  kind text not null default 'sync',
  changed_days integer not null default 0,
  skipped_rows integer not null default 0,
  note text
);
create index if not exists ishanga_calendar_sync_log_at_idx on ishanga_calendar_sync_log (at desc);

-- 6) Marks programs that the app schedules itself (for example Satsang). The sync never notifies for these.
alter table program_setup add column if not exists scheduled_in_app boolean not null default false;

-- Access (same style as teachers and teacher_plans)
alter table ishanga_calendar_settings enable row level security;
alter table ishanga_calendar_columns enable row level security;
alter table ishanga_calendar_place_map enable row level security;
alter table ishanga_calendar_entries enable row level security;
alter table ishanga_calendar_sync_log enable row level security;

revoke all on ishanga_calendar_settings, ishanga_calendar_columns, ishanga_calendar_place_map,
              ishanga_calendar_entries, ishanga_calendar_sync_log from anon;

-- Reading: the same volunteers who can read teacher plans, plus admins.
drop policy if exists sched_read on ishanga_calendar_settings;
create policy sched_read on ishanga_calendar_settings for select
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('admin'));
drop policy if exists sched_read on ishanga_calendar_columns;
create policy sched_read on ishanga_calendar_columns for select
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('admin'));
drop policy if exists sched_read on ishanga_calendar_place_map;
create policy sched_read on ishanga_calendar_place_map for select
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('admin'));
drop policy if exists sched_read on ishanga_calendar_entries;
create policy sched_read on ishanga_calendar_entries for select
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('admin'));
drop policy if exists sched_read on ishanga_calendar_sync_log;
create policy sched_read on ishanga_calendar_sync_log for select
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update') or has_role('admin'));

-- Confirming the mapping and editing the settings: admins only.
drop policy if exists admin_write on ishanga_calendar_settings;
create policy admin_write on ishanga_calendar_settings for all
  using (has_role('admin')) with check (has_role('admin'));
drop policy if exists admin_write on ishanga_calendar_columns;
create policy admin_write on ishanga_calendar_columns for all
  using (has_role('admin')) with check (has_role('admin'));
drop policy if exists admin_write on ishanga_calendar_place_map;
create policy admin_write on ishanga_calendar_place_map for all
  using (has_role('admin')) with check (has_role('admin'));

-- Running Sync now: admins and the scheduling role can write entries and add log lines.
drop policy if exists sync_write on ishanga_calendar_entries;
create policy sync_write on ishanga_calendar_entries for all
  using (has_role('scheduling') or has_role('admin'))
  with check (has_role('scheduling') or has_role('admin'));
drop policy if exists sync_log_insert on ishanga_calendar_sync_log;
create policy sync_log_insert on ishanga_calendar_sync_log for insert
  with check (has_role('scheduling') or has_role('admin'));

-- Result: the five new tables should be listed.
select table_name from information_schema.tables
where table_schema = 'public' and table_name like 'ishanga_calendar_%'
order by table_name;

-- OPTIONAL, run separately once you decide: mark Satsang as scheduled inside the app.
-- update program_setup set scheduled_in_app = true where name ilike '%satsang%';
