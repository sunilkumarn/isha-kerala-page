-- 175: Ishanga calendar sync history (the History view on the Ishanga Calendar)
-- One row per applied Sync now, including runs that changed nothing. Safe to run more than once.
-- Run on STAGING first, then production. Before it exists, the calendar shows "Not available yet" and Sync now still works.
-- No emails or keys are stored: names only.

create table if not exists ishanga_sync_history (
  id uuid primary key default gen_random_uuid(),
  ran_at timestamptz not null default now(),
  ran_by_name text not null,
  -- {ishangas_changed, added, changed, removed, requests_affected, requests: [{title, teacher}], truncated?}
  summary jsonb not null default '{}'::jsonb,
  -- [{ishanga_id, ishanga_name, kind ('added'|'changed'|'removed'), label, place, from_place, date_from, date_to}], date ranges, at most 500
  changes jsonb not null default '[]'::jsonb
);
create index if not exists ishanga_sync_history_ran_at_idx on ishanga_sync_history (ran_at desc);

alter table ishanga_sync_history enable row level security;

-- Read: the scheduling volunteers and admins (the calendar's History view).
drop policy if exists sched_read on ishanga_sync_history;
create policy sched_read on ishanga_sync_history for select
  using (has_role('scheduling') or has_role('admin'));

-- Insert: whoever may run Sync now (the sync route writes through the person's own sign-in). No update or delete.
drop policy if exists sync_history_insert on ishanga_sync_history;
create policy sync_history_insert on ishanga_sync_history for insert
  with check (has_role('scheduling') or has_role('admin'));

-- Result: the table should be listed.
select table_name from information_schema.tables where table_schema = 'public' and table_name = 'ishanga_sync_history';
