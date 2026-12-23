-- 177: one store for announcement messages ("message variants"). Run by hand, on staging first. Safe to run more than once.
--
-- What it changes (no new tables):
--   1. message_templates becomes the one store: one message per program + optional variant + language.
--      New columns: label_id (the variant: a Plan label of that program, from Settings; empty = the whole program), active,
--      updated_by_id (the person's sign-in id) and updated_by_name (their name as shown), created_at, updated_at.
--      The old free-text "variant", status and approved_at columns stay (nothing is dropped).
--   2. Existing messages are kept:
--      - message_templates: per program, variant and language the newest approved message (else the newest one) is the active one;
--        a free-text variant such as "7 days" is linked to the Plan label of that program with the same number of days when exactly one matches.
--        Every other row stays, marked inactive.
--      - communication_templates: each non-empty message is copied in (whole program, same language). The communication page used these
--        first, so a copied message is the active one; a message_templates row it replaces stays, inactive. communication_templates itself stays.
--   3. cities.name_ml: the centre's name in Malayalam, for Malayalam messages (Settings, Centres).
--   4. Reading: message_templates and communication_templates are read only by the communication coordinator and admin. Every other
--      policy on these two tables is removed, so a centre coordinator cannot read any template. Centre coordinators get only the filled
--      message for a request they can see, from the server (/api/request-message).
--      plan_labels: the communication coordinator may read them (the variant list).
--   5. save_message_variants(p_items jsonb): the Messages screen's Save, one call for every change. Communication coordinator or admin only.
--      It sets updated_by_id and updated_by_name itself, and keeps one active message per program, variant and language.
--
-- Not touched: requests, venues, contacts, plan_labels rows, the public website.

begin;

-- 1. columns
alter table public.message_templates add column if not exists label_id uuid references public.plan_labels(id) on delete set null;
alter table public.message_templates add column if not exists active boolean not null default true;
alter table public.message_templates add column if not exists updated_by_id uuid;
alter table public.message_templates add column if not exists updated_by_name text;
alter table public.message_templates add column if not exists created_at timestamptz not null default now();
alter table public.message_templates add column if not exists updated_at timestamptz not null default now();
alter table public.cities add column if not exists name_ml text;

-- 2a. a free-text variant ("7 days", "4 days") linked to the one Plan label of that program with that many days
update public.message_templates t
   set label_id = l.id
  from public.plan_labels l
 where t.label_id is null and coalesce(trim(t.variant), '') <> ''
   and l.program_name = t.program_name
   and l.days = nullif(substring(t.variant from '(\d+)'), '')::int
   and (select count(*) from public.plan_labels l2 where l2.program_name = t.program_name and l2.days = l.days) = 1;

-- 2b. one active message per program, variant and language: the newest approved, else the newest
with ranked as (
  select id, row_number() over (
           partition by program_name, coalesce(label_id::text, ''), coalesce(language, 'English')
           order by (status = 'Approved') desc, approved_at desc nulls last, updated_at desc, id) as n
    from public.message_templates
   where active
)
update public.message_templates t set active = false from ranked r where t.id = r.id and r.n > 1;

-- 2c. communication_templates copied in (once: a copy is recognised by its name)
do $$
declare c record;
begin
  for c in select program, language, body from public.communication_templates where coalesce(trim(body), '') <> '' loop
    if not exists (select 1 from public.message_templates m
                    where m.name = 'From creative sharing messages | ' || c.program || ' | ' || c.language) then
      update public.message_templates set active = false
       where program_name = c.program and label_id is null and coalesce(language, 'English') = c.language and active;
      insert into public.message_templates (name, program_name, language, variant, body, status, approved_at, active, label_id)
      values ('From creative sharing messages | ' || c.program || ' | ' || c.language, c.program, c.language, null, c.body,
              'Approved', now(), true, null);
    end if;
  end loop;
end $$;

create unique index if not exists message_templates_one_active
  on public.message_templates (program_name, coalesce(label_id::text, ''), coalesce(language, 'English')) where active;

-- 4. reading: the communication coordinator and admin only (every other policy on these two tables is dropped)
alter table public.message_templates enable row level security;
alter table public.communication_templates enable row level security;
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
            where schemaname = 'public' and tablename in ('message_templates', 'communication_templates')
              and policyname not in ('message_templates_comm_read', 'communication_templates_comm_read') loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
drop policy if exists message_templates_comm_read on public.message_templates;
create policy message_templates_comm_read on public.message_templates for select to authenticated
  using (has_role('communication') or has_role('admin'));
drop policy if exists communication_templates_comm_read on public.communication_templates;
create policy communication_templates_comm_read on public.communication_templates for select to authenticated
  using (has_role('communication') or has_role('admin'));

drop policy if exists plan_labels_comm_read on public.plan_labels;
create policy plan_labels_comm_read on public.plan_labels for select to authenticated
  using (has_role('communication') or has_role('admin'));

-- 5. Save: every changed message in one call
create or replace function public.save_message_variants(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb;
  v_id uuid;
  v_prog text;
  v_label uuid;
  v_lang text;
  v_name text;
begin
  if not (has_role('communication') or has_role('admin')) then
    raise exception 'Only the communication coordinator or an admin can change messages.';
  end if;
  select nullif(trim(full_name), '') into v_name from app_users where lower(email) = lower(auth.jwt() ->> 'email');
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_prog := nullif(trim(it ->> 'program_name'), '');
    v_lang := coalesce(nullif(trim(it ->> 'language'), ''), 'English');
    v_label := nullif(it ->> 'label_id', '')::uuid;
    if v_prog is null then raise exception 'A message has no program.'; end if;
    v_id := nullif(it ->> 'id', '')::uuid;
    if v_id is null then
      select id into v_id from message_templates
       where program_name = v_prog and label_id is not distinct from v_label and coalesce(language, 'English') = v_lang and active;
    end if;
    if v_id is null then
      insert into message_templates (name, program_name, label_id, language, body, status, approved_at, active, updated_by_id, updated_by_name, updated_at)
      values (v_prog || ' | ' || coalesce(v_label::text, '-') || ' | ' || v_lang, v_prog, v_label, v_lang, coalesce(it ->> 'body', ''),
              'Approved', now(), coalesce((it ->> 'active')::boolean, true), auth.uid(), v_name, now());
    else
      update message_templates
         set body = coalesce(it ->> 'body', body), active = coalesce((it ->> 'active')::boolean, active),
             status = 'Approved', approved_at = now(), updated_by_id = auth.uid(), updated_by_name = v_name, updated_at = now()
       where id = v_id;
    end if;
  end loop;
end $$;

revoke all on function public.save_message_variants(jsonb) from public, anon;
grant execute on function public.save_message_variants(jsonb) to authenticated;

commit;

-- Checks (read-only), after running:
--   select column_name from information_schema.columns where table_name = 'message_templates' and column_name in ('label_id','active','updated_by_id','updated_by_name');
--   select program_name, label_id, language, active, left(body, 40) from message_templates order by program_name, language, active desc;
--   select policyname, tablename from pg_policies where tablename in ('message_templates','communication_templates','plan_labels');
