-- 203: Program calendar. A program can be planned before anyone is chosen for it.
-- Run after 202, on STAGING first, then production. Safe to run more than once. Changes no existing program, plan or sheet entry.
-- Before it is run, a program still needs at least one Ishanga or volunteer, as now. If 202 is ever run again, run this again after it.
--
--   calendar_programs.unassigned    true: planned with no one on it yet, so it stays on the Program calendar by itself. Every other program shows
--                                   through its Ishangas, sheet days or volunteers, and an old record whose people have all gone stays hidden.
--   calendar_save                   as in 202, and also stores this mark
--   calendar_unassigned_history     such a program has no person's days, so its own days are logged

begin;

alter table public.calendar_programs add column if not exists unassigned boolean not null default false;

-- Only while no one is on it. When people are added or taken off, their own days are logged as before.
create or replace function public.calendar_unassigned_history() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.unassigned then perform calendar_log_days(null, null, new.id, 'app', null, null, null, null, null, new.start_date, new.end_date, calendar_program_name(new.label_id, new.title), new.place, new.organisation); end if;
  elsif tg_op = 'DELETE' then
    if old.unassigned then perform calendar_log_days(null, null, old.id, 'app', old.start_date, old.end_date, calendar_program_name(old.label_id, old.title), old.place, old.organisation, null, null, null, null, null); end if;
  elsif old.unassigned and new.unassigned then
    perform calendar_log_days(null, null, new.id, 'app', old.start_date, old.end_date, calendar_program_name(old.label_id, old.title), old.place, old.organisation,
      new.start_date, new.end_date, calendar_program_name(new.label_id, new.title), new.place, new.organisation);
  end if;
  return null;
end $$;
drop trigger if exists calendar_unassigned_history on public.calendar_programs;
create trigger calendar_unassigned_history after insert or update or delete on public.calendar_programs for each row execute function public.calendar_unassigned_history();
revoke all on function public.calendar_unassigned_history() from public, anon, authenticated;

-- The same as in 202, with p.unassigned stored on the program (never on a request's).
create or replace function public.calendar_save(p jsonb) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  pid uuid := nullif(p->>'program_id', '')::uuid; rid uuid := nullif(p->>'request_id', '')::uuid;
  org text := btrim(coalesce(p->>'organisation', '')); who text := public.calendar_actor(); x jsonb; n int;
  open boolean := coalesce((p->>'unassigned')::boolean, false) and rid is null;
begin
  if not (has_role('scheduling') or has_role('admin')) then raise exception 'Only the scheduling team can change the calendar.'; end if;
  if rid is not null and pid is null then select id into pid from calendar_programs where request_id = rid; end if;

  if jsonb_typeof(p->'volunteers') = 'array' and pid is not null then
    delete from calendar_program_volunteers where program_id = pid and not (p->'volunteers' ? volunteer_id::text);
  end if;
  if pid is null then
    insert into calendar_programs (label_id, title, start_date, end_date, place, organisation, status, request_id, created_by_name, unassigned)
    values (nullif(p->>'label_id', '')::uuid, coalesce(p->>'title', ''), (p->>'start')::date, (p->>'end')::date, coalesce(p->>'place', ''), org, coalesce(p->>'status', 'Planned'), rid, who, open)
    returning id into pid;
  else
    update calendar_programs set label_id = nullif(p->>'label_id', '')::uuid, title = coalesce(p->>'title', ''), start_date = (p->>'start')::date, end_date = (p->>'end')::date,
      place = coalesce(p->>'place', ''), organisation = org, status = coalesce(p->>'status', 'Planned'), unassigned = open, updated_at = now() where id = pid;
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
revoke all on function public.calendar_save(jsonb) from public, anon;
grant execute on function public.calendar_save(jsonb) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Result: 3 rows, all true.
select 'unassigned column' as what, count(*) = 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'calendar_programs' and column_name = 'unassigned'
union all select 'trigger', count(*) = 1 from pg_trigger where tgname = 'calendar_unassigned_history'
union all select 'calendar_save', pg_get_functiondef('public.calendar_save(jsonb)'::regprocedure) like '%unassigned%';
