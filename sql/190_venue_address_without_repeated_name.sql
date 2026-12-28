-- 190: venue addresses that begin with the venue's own name. DATA only. Safe to run more than once.
--
-- Such an address ("Heritage Hotel, near Main Post Office" for "Heritage Hotel") was hidden completely on the request, so the web update
-- person saw only the name and the pincode. This takes the repeated name off the front and keeps the rest: "near Main Post Office".
--
-- Left alone: an address that is only the name; an address where the name runs on into more words ("Town Hall Road" for "Town Hall");
-- one with nothing but a pincode after the name; the Malayalam address; every other column.
--
-- The result lists each venue changed, with its old and new address. Keep a copy of it (Export): it is the only record of the old text.
-- "No rows" means there was nothing to change.

with parts as (
  select id, address as old_address, btrim(address, E' \t\r\n') as a, regexp_replace(btrim(name, E' \t\r\n'), '[\s,;.\-]+$', '') as n
    from public.venues
), rest as (
  select id, old_address, substr(a, length(n) + 1) as tail
    from parts
   where n <> '' and lower(left(a, length(n))) = lower(n)
), fixed as (
  select id, old_address, regexp_replace(tail, '^[\s,;:.\-–—|]+', '') as new_address
    from rest
   where tail ~ '^\s*[,;:.\-–—|\n]'
)
update public.venues v set address = f.new_address
  from fixed f
 where v.id = f.id and f.new_address <> '' and f.new_address !~ '^[\d\s.\-]+$'
returning v.name, f.old_address, v.address as new_address, v.pincode, v.id;
