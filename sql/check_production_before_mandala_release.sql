-- READ ONLY: one select, it changes nothing. Run it in the PRODUCTION SQL editor before the release with WhatsApp groups, the Program calendar and
-- boarding points, and send the whole result. It says which files are already in place, and whether the tables of the hand-run WhatsApp groups files are there.
with fn as (
  select p.proname, pg_get_function_result(p.oid) as res, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
), col as (
  select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'
), need(step, what, have) as (
  select 'A your own WhatsApp groups files', 'column ' || w, exists (select 1 from col where c = w) from unnest(string_to_array(
    'wa_groups.id wa_groups.name wa_groups.group_type wa_groups.kind wa_groups.district wa_groups.centre wa_groups.language wa_groups.members wa_groups.link wa_groups.contact_email wa_groups.request_id wa_groups.started_on wa_groups.state wa_groups.merge_into wa_groups.merged_on wa_groups.counted_at wa_groups.created_at wa_groups.updated_at wa_groups.city_id wa_groups.welcome_sent_at wa_group_counts.id wa_group_counts.group_id wa_group_counts.members wa_group_counts.counted_on wa_group_counts.by_name wa_group_counts.created_at wa_settings.key wa_settings.value wa_group_kinds.name wa_group_kinds.sort', ' ')) w
  union all select 'A your own WhatsApp groups files', 'function ' || w, exists (select 1 from fn where proname = w) from unnest(array['mandala_programs', 'mandala_ishangas', 'group_contacts', 'set_group_count', 'set_request_supporters']) w
  union all select 'A your own WhatsApp groups files', 'mandala_programs() gives offerings and place', exists (select 1 from fn where proname = 'mandala_programs' and res like '%offerings%' and res like '%place%')
  union all select 'B needed by 202 and 205', 'column ' || w, exists (select 1 from col where c = w) from unnest(string_to_array(
    'plan_labels.kind plan_labels.program_name teacher_plans.place teacher_plans.status teacher_plans.days ishanga_calendar_entries.synced_at ishanga_calendar_entries.place_text ishanga_calendar_place_map.city_id requests.details requests.city_id sessions.venue_id venues.name_ml', ' ')) w
  union all select 'B needed by 202 and 205', 'function has_role', exists (select 1 from fn where proname = 'has_role')
  union all select 'online', 'program_setup.online', exists (select 1 from col where c = 'program_setup.online')
  union all select '193', 'function mandala_program_choices', exists (select 1 from fn where proname = 'mandala_program_choices')
  union all select '193', 'count guard', exists (select 1 from pg_trigger where tgname = 'wa_groups_guard_count')
  union all select '194', 'function mandala_confirmed_programs', exists (select 1 from fn where proname = 'mandala_confirmed_programs')
  union all select '196', 'it gives offerings', exists (select 1 from fn where proname = 'mandala_confirmed_programs' and res like '%offerings%')
  union all select '197', 'Temple offerings on its own tile', exists (select 1 from public.program_setup where name = 'Temple offerings' and coalesce(form_group, '') = '')
  union all select '198', 'counts by role', exists (select 1 from fn where proname = 'guard_wa_group_count' and prosrc like '%communication%')
  union all select '200', 'rule centre_people_mandala_read', exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'centre_people_mandala_read')
  union all select '201', 'mandala_ishangas gives the centre', exists (select 1 from fn where proname = 'mandala_ishangas' and res like '%centre%')
  union all select '202', w, to_regclass('public.' || w) is not null from unnest(array['volunteers', 'calendar_programs', 'ishanga_calendar_history']) w
  union all select '203', 'calendar_programs.unassigned', exists (select 1 from col where c = 'calendar_programs.unassigned')
  union all select '204', 'plan_labels.is_program', exists (select 1 from col where c = 'plan_labels.is_program')
  union all select '205', 'boarding_points', to_regclass('public.boarding_points') is not null
)
select step, case when bool_and(have) then 'in place' when not bool_or(have) then 'NOT in place' else 'PARTLY in place' end as result,
       string_agg(what, ', ') filter (where not have) as missing from need group by step
union all select 'C groups in the list', coalesce((select n_live_tup::text from pg_stat_user_tables where schemaname = 'public' and relname = 'wa_groups'), 'no table'), null
union all select 'D rules on people''s roles', coalesce((select string_agg(pg_get_constraintdef(oid), ' ; ') from pg_constraint where conrelid = 'public.app_users'::regclass and contype = 'c'), 'none'), null
order by 1;
