-- 192: Hatha Scheduling alone can confirm a Hatha request all the way to our website. Run by hand, on staging first, AFTER 191.
-- Safe to run more than once.
--
-- Confirming a Centre program publishes it on our website straight away. The functions behind that step accepted Program Scheduling, Web
-- update and admin only, so a Hatha-only person's Confirm was refused ("You are not allowed to publish") and the request went back.
-- Ashram (Foundation) programs are not touched: they still go to Awaiting web update for the web update person.
--
--   For a Hatha program's request only:  publish_request, sync_venue_from_request (pincode and map link to the venue list),
--                                        adopt_typed_venue (a venue the centre typed joins the venue list)
--   For a venue's name in Malayalam, which Confirm asks for: set_venue_ml, claim_venue_ml, save_venue_ml_suggestion
--                                        (Hatha Scheduling may already edit venues, sql/176)
--
-- Only the "who may do this" check in each function changes; the rest of its text is kept exactly as it is in this database. If a function
-- is not as expected, the file stops and NOTHING is changed. Nobody loses anything, and no data is changed.

begin;

do $$
declare
  f record; def text; web constant text := 'has_role\(\s*''web_update''(::text)?\s*\)'; also text; n int;
begin
  if to_regprocedure('public.is_hatha_request(uuid)') is null then raise exception 'Stopped, nothing changed: run sql/191 first'; end if;
  for f in select * from (values ('publish_request', true), ('sync_venue_from_request', true), ('adopt_typed_venue', true),
                                 ('set_venue_ml', false), ('claim_venue_ml', false), ('save_venue_ml_suggestion', false)) x(name, by_request)
  loop
    select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace and proname = f.name;
    if n <> 1 then raise exception 'Stopped, nothing changed: % found % times', f.name, n; end if;
    select pg_get_functiondef(oid) into def from pg_proc where pronamespace = 'public'::regnamespace and proname = f.name;
    continue when def like '%hatha_scheduling%';   -- already done
    select count(*) into n from regexp_matches(def, web, 'g');
    if n <> 1 or (f.by_request and def !~ 'p_request uuid') then
      raise exception 'Stopped, nothing changed: % is not as expected (web_update is named % times)', f.name, n;
    end if;
    also := case when f.by_request then '(has_role(''hatha_scheduling'') and public.is_hatha_request(p_request))' else 'has_role(''hatha_scheduling'')' end;
    execute regexp_replace(def, web, '(has_role(''web_update'') or ' || also || ')');
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- The result: six rows, all true.
select proname as function, prosrc like '%hatha_scheduling%' as hatha_scheduling_allowed
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('publish_request', 'sync_venue_from_request', 'adopt_typed_venue', 'set_venue_ml', 'claim_venue_ml', 'save_venue_ml_suggestion')
 order by 1;

-- ROLLBACK: takes the addition out again, the rest of each function stays. Remove the dashes and run. Do this before rolling back 191.
-- do $$
-- declare p record;
-- begin
--   for p in select oid from pg_proc where pronamespace = 'public'::regnamespace
--             and proname in ('publish_request', 'sync_venue_from_request', 'adopt_typed_venue', 'set_venue_ml', 'claim_venue_ml', 'save_venue_ml_suggestion')
--   loop
--     execute replace(replace(pg_get_functiondef(p.oid),
--       '(has_role(''web_update'') or (has_role(''hatha_scheduling'') and public.is_hatha_request(p_request)))', 'has_role(''web_update'')'),
--       '(has_role(''web_update'') or has_role(''hatha_scheduling''))', 'has_role(''web_update'')');
--   end loop;
-- end $$;
