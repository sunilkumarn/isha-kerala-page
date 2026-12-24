-- 177: announcement messages with versions and approval. Run by hand, on staging first. Safe to run more than once.
-- It replaces the earlier 177_message_variants.sql: on staging, where that one already ran, this one finds its columns and skips them.
--
--   1. message_templates is the VARIANT (program + optional variant + language). It keeps the columns of the earlier 177 (label_id,
--      active, updated_by_*, created_at, updated_at) and gains:
--        versioning      'rolling' (one message, new versions over time) or 'monthly' (one message per month)
--        active_version  rolling only: the approved version that newly Web-updated requests get
--      Its old body column stays; the text now lives in message_versions.
--   2. message_versions (new): the texts. version number, body, status draft/approved, approved_by (+ name), created_by (+ name);
--      period 'yyyy-mm' for a monthly variant (one per month), empty for a rolling one.
--      Every existing message becomes DRAFT v1 of its variant (nothing is approved automatically).
--   3. requests: message_version_id (the version a request's card shows, rolling variants) and message_detached.
--      request_message_changes (new): who moved a request to another version, or detached it, and when.
--   4. When a request becomes Web updated, a trigger attaches it to its rolling variant's active version in the same write.
--      Nobody but the communication coordinator or an admin can change message_version_id or message_detached.
--   5. Reading: message_templates, message_versions and request_message_changes are read by the communication coordinator and admin
--      (every other policy on the template tables is removed). Centre coordinators get only the filled message of their own requests,
--      from the server (/api/request-message). Writing: only through the functions below, communication coordinator or admin.
--   6. Functions: create_message, save_message_draft, approve_message_version, unapprove_message_version,
--      make_active_message_version, new_message_version, set_request_message_version. The earlier save_message_variants is dropped.
--   7. cities.name_ml: the centre's name in Malayalam (Settings, Centres).
--   8. DATA: the existing Monthly Satsang variants are monthly (matched on the stored program name, any case); every other variant
--      stays rolling. A variant made monthly keeps its texts: its newest one becomes this month's message, the others stay, unlisted.
--      set_message_versioning changes it later from the Messages screen. The app only reads the versioning value.
--
-- Not touched: request statuses, venues, contacts, plan_labels rows, the public website.

begin;

-- 1. variants
alter table public.message_templates add column if not exists label_id uuid references public.plan_labels(id) on delete set null;
alter table public.message_templates add column if not exists active boolean not null default true;
alter table public.message_templates add column if not exists updated_by_id uuid;
alter table public.message_templates add column if not exists updated_by_name text;
alter table public.message_templates add column if not exists created_at timestamptz not null default now();
alter table public.message_templates add column if not exists updated_at timestamptz not null default now();
alter table public.message_templates add column if not exists versioning text not null default 'rolling';
alter table public.message_templates add column if not exists active_version uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'message_templates_versioning_check') then
    alter table public.message_templates add constraint message_templates_versioning_check check (versioning in ('rolling', 'monthly'));
  end if;
end $$;
alter table public.cities add column if not exists name_ml text;

-- 1a. a free-text variant ("7 days") linked to the one Plan label of that program with that many days
update public.message_templates t
   set label_id = l.id
  from public.plan_labels l
 where t.label_id is null and coalesce(trim(t.variant), '') <> ''
   and l.program_name = t.program_name
   and l.days = nullif(substring(t.variant from '(\d+)'), '')::int
   and (select count(*) from public.plan_labels l2 where l2.program_name = t.program_name and l2.days = l.days) = 1;

-- 1b. one active variant per program, variant and language (the newest approved, else the newest); the others stay, inactive
with ranked as (
  select id, row_number() over (
           partition by program_name, coalesce(label_id::text, ''), coalesce(language, 'English')
           order by (status = 'Approved') desc, approved_at desc nulls last, updated_at desc, id) as n
    from public.message_templates where active
)
update public.message_templates t set active = false from ranked r where t.id = r.id and r.n > 1;

-- 1c. the earlier creative sharing messages copied in once (recognised by name)
do $$
declare c record;
begin
  for c in select program, language, body from public.communication_templates where coalesce(trim(body), '') <> '' loop
    if not exists (select 1 from public.message_templates m where m.name = 'From creative sharing messages | ' || c.program || ' | ' || c.language) then
      update public.message_templates set active = false
       where program_name = c.program and label_id is null and coalesce(language, 'English') = c.language and active;
      insert into public.message_templates (name, program_name, language, variant, body, status, approved_at, active, label_id)
      values ('From creative sharing messages | ' || c.program || ' | ' || c.language, c.program, c.language, null, c.body, 'Approved', now(), true, null);
    end if;
  end loop;
end $$;

create unique index if not exists message_templates_one_active
  on public.message_templates (program_name, coalesce(label_id::text, ''), coalesce(language, 'English')) where active;

-- 2. versions
create table if not exists public.message_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.message_templates(id) on delete cascade,
  version int not null,
  period text check (period ~ '^\d{4}-\d{2}$'),
  body text not null default '',
  status text not null default 'draft' check (status in ('draft', 'approved')),
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_by_name text,
  updated_at timestamptz not null default now()
);
create unique index if not exists message_versions_number on public.message_versions (template_id, version);
create unique index if not exists message_versions_month on public.message_versions (template_id, period) where period is not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'message_templates_active_version_fkey') then
    alter table public.message_templates add constraint message_templates_active_version_fkey
      foreign key (active_version) references public.message_versions(id) on delete set null;
  end if;
end $$;

-- 2a. every existing message becomes draft v1 (once)
insert into public.message_versions (template_id, version, body, status, created_by_name)
select t.id, 1, t.body, 'draft', t.updated_by_name
  from public.message_templates t
 where coalesce(trim(t.body), '') <> ''
   and not exists (select 1 from public.message_versions v where v.template_id = t.id);

-- 2b. DATA: Monthly Satsang variants are monthly (once; any case of the stored name)
update public.message_templates set versioning = 'monthly', active_version = null
 where lower(trim(program_name)) like 'monthly satsang%' and versioning <> 'monthly';
-- a monthly variant's newest text without a month becomes this month's message (when this month has none yet)
update public.message_versions v set period = to_char(now(), 'YYYY-MM')
  from public.message_templates t
 where t.id = v.template_id and t.versioning = 'monthly' and v.period is null
   and v.version = (select max(x.version) from public.message_versions x where x.template_id = t.id and x.period is null)
   and not exists (select 1 from public.message_versions y where y.template_id = t.id and y.period = to_char(now(), 'YYYY-MM'));

-- 3. requests
alter table public.requests add column if not exists message_version_id uuid references public.message_versions(id) on delete set null;
alter table public.requests add column if not exists message_detached boolean not null default false;
create table if not exists public.request_message_changes (
  id bigserial primary key,
  request_id uuid not null references public.requests(id) on delete cascade,
  from_version uuid references public.message_versions(id) on delete set null,
  to_version uuid references public.message_versions(id) on delete set null,
  detached boolean not null default false,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);
create index if not exists request_message_changes_request on public.request_message_changes (request_id, changed_at desc);

-- the variant a request belongs to: its program (without "(Private institution)"), the Plan label that fits its days and language,
-- its language; the label's own message first, else the whole program's
create or replace function public.message_variant_for(p_program text, p_language text, p_start date, p_end date)
returns uuid
language sql stable security definer set search_path = public
as $$
  with prog as (select regexp_replace(coalesce(p_program, ''), '\s*\(Private institution\)\s*$', '', 'i') as name,
                       case when p_start is null then 0 else (coalesce(p_end, p_start) - p_start) + 1 end as days),
  lab as (
    select l.id from plan_labels l, prog
     where l.program_name = prog.name and (l.days is null or l.days = prog.days) and (l.language is null or l.language = p_language)
     order by (l.days is not null)::int + (l.language is not null)::int desc limit 1)
  select t.id from message_templates t, prog
   where t.active and t.program_name = prog.name and coalesce(t.language, 'English') = coalesce(nullif(p_language, ''), 'English')
     and (t.label_id = (select id from lab) or t.label_id is null)
   order by (t.label_id is not null) desc limit 1
$$;

-- 4. the attach on Web updated, and the guard on the two columns
create or replace function public.requests_message_attach()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid; v_active uuid;
begin
  if (new.message_version_id is distinct from old.message_version_id or new.message_detached is distinct from old.message_detached)
     and coalesce(current_setting('app.message_attach', true), '') <> '1'
     and not (has_role('communication') or has_role('admin')) then
    new.message_version_id := old.message_version_id;
    new.message_detached := old.message_detached;
  end if;
  if new.status = 'Web updated' and old.status is distinct from 'Web updated'
     and new.message_version_id is null and not new.message_detached then
    v_tpl := message_variant_for(new.program_name, new.language, new.start_date, new.end_date);
    if v_tpl is not null then
      select t.active_version into v_active from message_templates t
       join message_versions v on v.id = t.active_version and v.status = 'approved'
       where t.id = v_tpl and t.versioning = 'rolling';
      new.message_version_id := v_active;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_message_attach on public.requests;
create trigger requests_message_attach before update on public.requests
  for each row execute function public.requests_message_attach();

-- 5. reading
alter table public.message_templates enable row level security;
alter table public.communication_templates enable row level security;
alter table public.message_versions enable row level security;
alter table public.request_message_changes enable row level security;
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
            where schemaname = 'public' and tablename in ('message_templates', 'communication_templates', 'message_versions', 'request_message_changes')
              and policyname not in ('message_templates_comm_read', 'communication_templates_comm_read', 'message_versions_comm_read', 'request_message_changes_comm_read') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop policy if exists message_templates_comm_read on public.message_templates;
create policy message_templates_comm_read on public.message_templates for select to authenticated using (has_role('communication') or has_role('admin'));
drop policy if exists communication_templates_comm_read on public.communication_templates;
create policy communication_templates_comm_read on public.communication_templates for select to authenticated using (has_role('communication') or has_role('admin'));
drop policy if exists message_versions_comm_read on public.message_versions;
create policy message_versions_comm_read on public.message_versions for select to authenticated using (has_role('communication') or has_role('admin'));
drop policy if exists request_message_changes_comm_read on public.request_message_changes;
create policy request_message_changes_comm_read on public.request_message_changes for select to authenticated using (has_role('communication') or has_role('admin'));
drop policy if exists plan_labels_comm_read on public.plan_labels;
create policy plan_labels_comm_read on public.plan_labels for select to authenticated using (has_role('communication') or has_role('admin'));

-- 6. writing: one function per action, communication coordinator or admin
drop function if exists public.save_message_variants(jsonb);

create or replace function public.message_editor_name()
returns text language sql stable security definer set search_path = public
as $$ select nullif(trim(full_name), '') from app_users where lower(email) = lower(auth.jwt() ->> 'email') $$;

create or replace function public.message_editor_check()
returns void language plpgsql stable security definer set search_path = public
as $$ begin
  if not (has_role('communication') or has_role('admin')) then
    raise exception 'Only the communication coordinator or an admin can change messages.';
  end if;
end $$;

-- a new variant with its first draft (or, for an existing variant, a new month)
create or replace function public.create_message(p_program text, p_label uuid, p_language text, p_versioning text, p_body text, p_period text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid; v_id uuid; v_n int;
begin
  perform message_editor_check();
  if coalesce(trim(p_program), '') = '' then raise exception 'Choose a program.'; end if;
  if p_versioning not in ('rolling', 'monthly') then raise exception 'Choose rolling or monthly.'; end if;
  if p_versioning = 'monthly' and coalesce(p_period, '') !~ '^\d{4}-\d{2}$' then raise exception 'Choose the month.'; end if;
  select id into v_tpl from message_templates
   where active and program_name = trim(p_program) and label_id is not distinct from p_label and coalesce(language, 'English') = coalesce(nullif(p_language, ''), 'English');
  if v_tpl is null then
    insert into message_templates (name, program_name, label_id, language, body, status, active, versioning, updated_by_id, updated_by_name)
    values (trim(p_program) || ' | ' || coalesce(p_label::text, '-') || ' | ' || coalesce(nullif(p_language, ''), 'English'), trim(p_program), p_label,
            coalesce(nullif(p_language, ''), 'English'), '', 'Draft', true, p_versioning, auth.uid(), message_editor_name())
    returning id into v_tpl;
  end if;
  if (select versioning from message_templates where id = v_tpl) = 'monthly' then
    if exists (select 1 from message_versions where template_id = v_tpl and period = p_period) then
      raise exception 'There is already a message for that month.';
    end if;
  end if;
  select coalesce(max(version), 0) + 1 into v_n from message_versions where template_id = v_tpl;
  insert into message_versions (template_id, version, period, body, status, created_by, created_by_name, updated_by_name)
  values (v_tpl, v_n, case when p_versioning = 'monthly' then p_period end, coalesce(p_body, ''), 'draft', auth.uid(), message_editor_name(), message_editor_name())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.save_message_draft(p_version uuid, p_body text)
returns void language plpgsql security definer set search_path = public
as $$ begin
  perform message_editor_check();
  update message_versions set body = coalesce(p_body, ''), updated_by_name = message_editor_name(), updated_at = now()
   where id = p_version and status = 'draft';
  if not found then raise exception 'Approved versions can''t be edited. Start a new version to change the text.'; end if;
end $$;

-- approve (saving the text too); a rolling variant's version becomes active when asked, or when the variant has none
create or replace function public.approve_message_version(p_version uuid, p_body text, p_make_active boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid; v_kind text; v_active uuid;
begin
  perform message_editor_check();
  select v.template_id, t.versioning, t.active_version into v_tpl, v_kind, v_active
    from message_versions v join message_templates t on t.id = v.template_id where v.id = p_version and v.status = 'draft';
  if v_tpl is null then raise exception 'Only a draft can be approved.'; end if;
  update message_versions
     set body = coalesce(p_body, body), status = 'approved', approved_by = auth.uid(), approved_by_name = message_editor_name(), approved_at = now(),
         updated_by_name = message_editor_name(), updated_at = now()
   where id = p_version;
  if v_kind = 'rolling' and (p_make_active or v_active is null) then
    update message_templates set active_version = p_version, updated_at = now() where id = v_tpl;
  end if;
end $$;

-- back to draft; when it was the active version, the newest other approved version becomes active (or none). Returns that version's number.
create or replace function public.unapprove_message_version(p_version uuid)
returns int language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid; v_next uuid; v_n int;
begin
  perform message_editor_check();
  update message_versions set status = 'draft', approved_by = null, approved_by_name = null, approved_at = null,
         updated_by_name = message_editor_name(), updated_at = now()
   where id = p_version and status = 'approved' returning template_id into v_tpl;
  if v_tpl is null then raise exception 'That version is not approved.'; end if;
  if (select active_version from message_templates where id = v_tpl) = p_version then
    select id, version into v_next, v_n from message_versions where template_id = v_tpl and status = 'approved' order by version desc limit 1;
    update message_templates set active_version = v_next, updated_at = now() where id = v_tpl;
  else
    select v.version into v_n from message_templates t join message_versions v on v.id = t.active_version where t.id = v_tpl;
  end if;
  return v_n;
end $$;

create or replace function public.make_active_message_version(p_version uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid;
begin
  perform message_editor_check();
  select v.template_id into v_tpl from message_versions v join message_templates t on t.id = v.template_id
   where v.id = p_version and v.status = 'approved' and t.versioning = 'rolling';
  if v_tpl is null then raise exception 'Only an approved version of a rolling message can be made active.'; end if;
  update message_templates set active_version = p_version, updated_at = now() where id = v_tpl;
end $$;

-- a new draft vN+1 with the text of p_from (rolling); an existing draft is reused instead of making a second one
create or replace function public.new_message_version(p_from uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare v_tpl uuid; v_body text; v_id uuid; v_n int;
begin
  perform message_editor_check();
  select v.template_id, v.body into v_tpl, v_body from message_versions v join message_templates t on t.id = v.template_id
   where v.id = p_from and t.versioning = 'rolling';
  if v_tpl is null then raise exception 'No such rolling message.'; end if;
  select id into v_id from message_versions where template_id = v_tpl and status = 'draft' order by version desc limit 1;
  if v_id is not null then return v_id; end if;
  select coalesce(max(version), 0) + 1 into v_n from message_versions where template_id = v_tpl;
  insert into message_versions (template_id, version, body, status, created_by, created_by_name, updated_by_name)
  values (v_tpl, v_n, v_body, 'draft', auth.uid(), message_editor_name(), message_editor_name()) returning id into v_id;
  return v_id;
end $$;

-- move one request's card to another approved version of its variant, or detach it; recorded with who and when
create or replace function public.set_request_message_version(p_request uuid, p_version uuid, p_detach boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare r record; v_tpl uuid;
begin
  perform message_editor_check();
  select id, program_name, language, start_date, end_date, message_version_id into r from requests where id = p_request;
  if r.id is null then raise exception 'No such request.'; end if;
  if not coalesce(p_detach, false) then
    v_tpl := message_variant_for(r.program_name, r.language, r.start_date, r.end_date);
    if not exists (select 1 from message_versions where id = p_version and status = 'approved' and template_id = v_tpl) then
      raise exception 'Choose an approved version of this request''s message.';
    end if;
  end if;
  perform set_config('app.message_attach', '1', true);
  update requests set message_version_id = case when coalesce(p_detach, false) then null else p_version end,
                      message_detached = coalesce(p_detach, false)
   where id = p_request;
  insert into request_message_changes (request_id, from_version, to_version, detached, changed_by, changed_by_name)
  values (p_request, r.message_version_id, case when coalesce(p_detach, false) then null else p_version end, coalesce(p_detach, false), auth.uid(), message_editor_name());
end $$;

-- rolling or monthly, for one variant. To monthly: no active version, and the newest text without a month becomes this month's.
create or replace function public.set_message_versioning(p_template uuid, p_versioning text)
returns void language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_month text := to_char(now(), 'YYYY-MM');
begin
  perform message_editor_check();
  if p_versioning not in ('rolling', 'monthly') then raise exception 'Choose rolling or monthly.'; end if;
  update message_templates set versioning = p_versioning, active_version = case when p_versioning = 'monthly' then null else active_version end,
         updated_by_id = auth.uid(), updated_by_name = message_editor_name(), updated_at = now()
   where id = p_template;
  if not found then raise exception 'No such message.'; end if;
  if p_versioning = 'monthly' and not exists (select 1 from message_versions where template_id = p_template and period = v_month) then
    select id into v_id from message_versions where template_id = p_template and period is null order by version desc limit 1;
    if v_id is not null then update message_versions set period = v_month, updated_at = now() where id = v_id; end if;
  end if;
end $$;

revoke all on function public.set_message_versioning(uuid, text) from public, anon;
grant execute on function public.set_message_versioning(uuid, text) to authenticated;
revoke all on function public.create_message(text, uuid, text, text, text, text) from public, anon;
revoke all on function public.save_message_draft(uuid, text) from public, anon;
revoke all on function public.approve_message_version(uuid, text, boolean) from public, anon;
revoke all on function public.unapprove_message_version(uuid) from public, anon;
revoke all on function public.make_active_message_version(uuid) from public, anon;
revoke all on function public.new_message_version(uuid) from public, anon;
revoke all on function public.set_request_message_version(uuid, uuid, boolean) from public, anon;
revoke all on function public.message_variant_for(text, text, date, date) from public, anon;
grant execute on function public.create_message(text, uuid, text, text, text, text) to authenticated;
grant execute on function public.save_message_draft(uuid, text) to authenticated;
grant execute on function public.approve_message_version(uuid, text, boolean) to authenticated;
grant execute on function public.unapprove_message_version(uuid) to authenticated;
grant execute on function public.make_active_message_version(uuid) to authenticated;
grant execute on function public.new_message_version(uuid) to authenticated;
grant execute on function public.set_request_message_version(uuid, uuid, boolean) to authenticated;

commit;

-- Verification (read-only), after running:
-- select
--   (select count(*) from information_schema.columns where table_name = 'message_templates' and column_name in ('versioning','active_version','label_id','active')) as template_cols,       -- 4
--   (select count(*) from information_schema.columns where table_name = 'requests' and column_name in ('message_version_id','message_detached')) as request_cols,                         -- 2
--   (select count(*) from information_schema.tables where table_name in ('message_versions','request_message_changes')) as new_tables,                                                 -- 2
--   (select count(*) from message_versions where status = 'approved') as approved_versions,                                                                                            -- 0 right after the first run
--   (select count(*) from message_templates t where t.active and coalesce(trim(t.body), '') <> '' and not exists (select 1 from message_versions v where v.template_id = t.id)) as not_migrated, -- 0
--   (select count(*) from pg_trigger where tgname = 'requests_message_attach') as attach_trigger,                                                                                     -- 1
--   (select string_agg(policyname, ', ' order by policyname) from pg_policies where tablename in ('message_templates','message_versions','request_message_changes','communication_templates')) as policies;
-- The variants that are monthly (the Monthly Satsang ones after the first run), with their months:
-- select t.program_name, t.language, t.versioning, string_agg(coalesce(v.period, '(no month)') || ' ' || v.status, ', ' order by v.period desc nulls last) as months
--   from message_templates t left join message_versions v on v.template_id = t.id
--  where t.active and t.versioning = 'monthly' group by t.id, t.program_name, t.language, t.versioning order by t.program_name, t.language;
