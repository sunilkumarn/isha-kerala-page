-- 185: recreate what SQL 172 and SQL 174 added on staging. Those two files were run on staging by hand and never committed,
-- so production could not get them from the repo. Rebuilt from the live staging schema:
--   172  cities.short_name           nullable text, at most 24 characters (the Settings, Centres "Short name" field)
--   174  request_ishangas            the extra Ishangas on a request (the main one stays in requests.teacher_id)
--                                    request_id -> requests.id, teacher_id -> teachers.id, added_by_name, added_at default now(),
--                                    primary key (request_id, teacher_id)
-- Safe to re-run and safe on staging, where both already exist: every step checks first, nothing is dropped, no data changes.
-- Access follows the code: the volunteer team (scheduling, Hatha scheduling, web update; has_role counts an admin as every role)
-- reads; only scheduling and Hatha scheduling (and admin) add or remove. No access for anon. Centre coordinators and the creative
-- team never read this table (the code treats it as unreadable for them: main Ishanga only).

-- 1. cities.short_name (172)
alter table public.cities add column if not exists short_name text;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.cities'::regclass and conname = 'cities_short_name_len') then
    alter table public.cities add constraint cities_short_name_len check (short_name is null or char_length(short_name) <= 24) not valid;
  end if;
end $$;

-- 2. request_ishangas (174)
create table if not exists public.request_ishangas (
  request_id    uuid not null references public.requests(id) on delete cascade,
  teacher_id    uuid not null references public.teachers(id) on delete cascade,
  added_by_name text,
  added_at      timestamptz not null default now(),
  primary key (request_id, teacher_id)
);

create index if not exists request_ishangas_teacher_idx on public.request_ishangas (teacher_id);

alter table public.request_ishangas enable row level security;

revoke all on public.request_ishangas from anon;
grant select, insert, delete on public.request_ishangas to authenticated;

drop policy if exists request_ishangas_team_read on public.request_ishangas;
create policy request_ishangas_team_read on public.request_ishangas for select to authenticated
  using (has_role('scheduling') or has_role('hatha_scheduling') or has_role('web_update'));

drop policy if exists request_ishangas_planner_insert on public.request_ishangas;
create policy request_ishangas_planner_insert on public.request_ishangas for insert to authenticated
  with check (has_role('scheduling') or has_role('hatha_scheduling'));

drop policy if exists request_ishangas_planner_delete on public.request_ishangas;
create policy request_ishangas_planner_delete on public.request_ishangas for delete to authenticated
  using (has_role('scheduling') or has_role('hatha_scheduling'));

-- Check (read-only), run on staging and on production afterwards and compare:
-- select column_name, data_type, is_nullable from information_schema.columns
--  where table_schema = 'public' and (table_name = 'request_ishangas' or (table_name = 'cities' and column_name = 'short_name'));
-- select policyname, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'request_ishangas';
-- select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.request_ishangas'::regclass;
