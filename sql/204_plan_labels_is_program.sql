-- 204: Plan labels say which of them are programs. Only those are shown on the Program calendar; breaks, volunteering, meetings and the like are not.
-- Run after 202 and 203, on STAGING first, then production. Safe to run more than once: the starting values are set only the first time,
-- so what an admin ticks later in Settings > Plan labels is never changed back.
-- Before it is run, the Program calendar shows everything, as now. The Ishanga calendar always shows everything.
-- Starting values: a label that stands for a request program, or that centres ask for (kind "Centre asks"), is a program. The rest are not.

begin;

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'plan_labels' and column_name = 'is_program') then
    alter table public.plan_labels add column is_program boolean not null default false;
    update public.plan_labels set is_program = true where kind = 'c' or nullif(btrim(program_name), '') is not null;
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- Result: every label, and whether it is on the Program calendar.
select label, is_program from public.plan_labels order by is_program desc, label;
