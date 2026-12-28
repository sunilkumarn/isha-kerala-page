-- 195: a WhatsApp group's point of contact is a name and a phone number, and needs no login. Run by hand, on staging first, after
-- sql/190_whatsapp_groups.sql. Safe to run more than once. It adds two empty columns; no data is changed.
--
-- contact_email stays and is optional: only for a person with the Group contact role who updates the group's member count.

begin;

alter table public.wa_groups add column if not exists contact_name text;
alter table public.wa_groups add column if not exists contact_phone text;

commit;

notify pgrst, 'reload schema';

-- The result: two rows, contact_name and contact_phone.
select column_name, data_type, is_nullable from information_schema.columns
 where table_schema = 'public' and table_name = 'wa_groups' and column_name in ('contact_name', 'contact_phone') order by 1;

-- ROLLBACK (the names and numbers typed are lost): alter table public.wa_groups drop column if exists contact_name, drop column if exists contact_phone;
