-- 181: one-time DATA fix. Run by hand, on staging first, AFTER 177 and 180. Safe to run more than once.
--
-- Requests that were already Web updated before 177 added the attach trigger have no message version, so their cards show nothing
-- and Communication lists them as "No version attached". This attaches each such request to its message's ACTIVE approved version,
-- exactly as the trigger does when a request becomes Web updated, and records it in request_message_changes.
--
-- Only: status Web updated, the event has not ended (or has no date yet), no version attached yet, not detached, and the request's
-- message is rolling with an approved active version. Monthly messages need no attaching (they are picked by month).
-- Nothing else is changed.

begin;

-- the same switch set_request_message_version uses, so the guard on message_version_id lets this through
select set_config('app.message_attach', '1', true);

with cand as (
  select r.id, t.active_version as version_id
    from public.requests r
    cross join lateral (select public.message_variant_for(r.program_name, r.language, r.start_date, r.end_date) as tpl) m
    join public.message_templates t on t.id = m.tpl and t.versioning = 'rolling'
    join public.message_versions v on v.id = t.active_version and v.status = 'approved'
   where r.status = 'Web updated'
     and r.message_version_id is null
     and not r.message_detached
     and (coalesce(r.end_date, r.start_date) is null or coalesce(r.end_date, r.start_date) >= current_date)
), done as (
  update public.requests r set message_version_id = c.version_id
    from cand c
   where r.id = c.id
  returning r.id, c.version_id
)
insert into public.request_message_changes (request_id, from_version, to_version, detached, changed_by, changed_by_name)
select id, null, version_id, false, null, 'Attached when sql/181 ran' from done;

commit;

-- Verification (read-only), after running:
-- upcoming Web updated requests by program and language, attached or not (rolling messages should now be attached):
-- select regexp_replace(r.program_name, '\s*\(Private institution\)\s*$', '', 'i') as program, r.language,
--        count(*) filter (where r.message_version_id is not null) as attached, count(*) filter (where r.message_version_id is null) as not_attached
--   from requests r
--  where r.status = 'Web updated' and (coalesce(r.end_date, r.start_date) is null or coalesce(r.end_date, r.start_date) >= current_date)
--  group by 1, 2 order by 1, 2;
-- the attaches this file made:
-- select count(*) from request_message_changes where changed_by_name = 'Attached when sql/181 ran';
