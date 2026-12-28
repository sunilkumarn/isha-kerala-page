-- 199: links the imported WhatsApp groups whose centre is spelled differently in Settings > Centres. Run by hand, after the import.
-- Safe to run more than once. Already corrected on staging (19 groups); needed on production.
--   Kasaragod -> Kasargode, Thripunithura -> Tripunithura
-- Without the link (city_id) the centre's coordinator does not see these groups. Only groups with no link are touched; the group's own
-- name, its members and everything else stay as they are.

begin;

update public.wa_groups g
   set city_id = c.id, centre = c.name
  from (values ('Kasaragod', 'kasargode'), ('Thripunithura', 'tripunithura')) as m(written, slug)
  join public.cities c on c.slug = m.slug
 where g.city_id is null and lower(btrim(g.centre)) = lower(m.written);

commit;

-- The result: no rows. Any row here is a centre name that still matches no centre.
select centre, count(*) from public.wa_groups where city_id is null group by centre order by centre;

-- ROLLBACK, for the groups corrected here (remove the dashes and run):
-- update public.wa_groups g set city_id = null, centre = m.written
--   from (values ('Kasaragod', 'kasargode'), ('Thripunithura', 'tripunithura')) as m(written, slug) join public.cities c on c.slug = m.slug
--  where g.city_id = c.id and g.request_id is null;
