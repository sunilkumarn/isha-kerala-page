-- 179: an index for the centre coordinator's Requests list. Run by hand, on staging first. Safe to run more than once.
--
-- The list reads one centre at a time, 30 rows, filtered by the program's dates and ordered newest first by start date then id;
-- "Show more" continues after the last row shown (keyset paging, no offset). This index lets the database walk one centre's
-- requests already in that order and stop after 30 rows, however many old requests the centre collects.
-- Nothing else changes: no table, column or policy.
--
-- Optional check first: the plan of the first page (replace the uuid with a real centre id and the date with today minus 14 days).
--   explain analyze
--   select id from public.requests
--   where city_id = '00000000-0000-0000-0000-000000000000'
--     and status not in ('Archived', 'Central')
--     and (end_date >= '2026-12-09' or (end_date is null and start_date >= '2026-12-09') or start_date is null)
--   order by start_date desc nulls first, id desc
--   limit 30;
-- Without the index it shows a Sort over the centre's requests; with it, an Index Scan on requests_city_start_id_idx and no Sort.

create index if not exists requests_city_start_id_idx
  on public.requests (city_id, start_date desc nulls first, id desc);
