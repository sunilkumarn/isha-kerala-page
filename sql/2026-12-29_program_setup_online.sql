-- Program setup: "Online". Requests for an online program have no venue: it is not shown, not asked and not required.
-- Safe to run more than once, and safe to run before or after the app is deployed. Nothing else is changed; no program is turned on.
alter table public.program_setup add column if not exists online boolean not null default false;
notify pgrst, 'reload schema';

-- Check: one row, boolean, false.
select column_name, data_type, column_default from information_schema.columns
 where table_schema = 'public' and table_name = 'program_setup' and column_name = 'online';
