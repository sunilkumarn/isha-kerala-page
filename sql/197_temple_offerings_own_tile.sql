-- 197: Temple offerings is its own tile on the request form, next to Hatha Yoga, no longer inside "Free offerings". Run by hand, on staging
-- first. Safe to run more than once. One row of program_setup changes: its group on the form and its position. No request is changed.
-- (The group can also be changed in Settings > Program setup > Temple offerings > Request form: "Its own tile"; the position cannot.)

update public.program_setup set form_group = null, sort_order = 45 where name = 'Temple offerings';

-- The result: Temple offerings, empty, 45.
select name, form_group, sort_order from public.program_setup where name = 'Temple offerings';

-- ROLLBACK: update public.program_setup set form_group = 'Free offerings', sort_order = 82 where name = 'Temple offerings';
