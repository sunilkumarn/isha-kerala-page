-- 180: delivery of the announcement message, for the programs that track it. Run by hand, on staging first, AFTER 177. Safe to run more than once.
--
--   1. program_setup.track_delivery (on/off, default off): "Track delivery of announcement". Admin changes it in Program setup through
--      set_program_track_delivery. DATA: switched on for the programs named Inner Engineering and Monthly Satsang (any case), once, when
--      the column is first added; after that only Program setup changes it.
--   2. requests.message_delivered_by (the person's sign-in id) and message_delivered_by_name (their name as shown), next to the
--      existing message_delivered_at. Who marked it is shown by name, never email.
--   3. set_message_delivered(p_request, p_on): Mark as delivered / Undo. Communication coordinator or admin only, only for a program
--      that tracks delivery, and to mark it: the request is Web updated and an approved message applies (rolling: its attached version;
--      monthly: the approved message of its month and language). Writes a history line ("Message delivered" / "Message moved back to
--      deliver"), which a centre coordinator's history leaves out.
--   No version is stored: sending another version after a delivery is done by hand.
--
-- Not touched: creative_action (its msg_delivered and msg_undo are no longer used by the app), message texts, other roles' rules.

begin;

-- 1. the setting, and its first value (only when the column is new)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'program_setup' and column_name = 'track_delivery') then
    alter table public.program_setup add column track_delivery boolean not null default false;
    update public.program_setup set track_delivery = true where lower(trim(name)) in ('inner engineering', 'monthly satsang');
  end if;
end $$;

-- 2. who marked it
alter table public.requests add column if not exists message_delivered_by uuid;
alter table public.requests add column if not exists message_delivered_by_name text;

-- 3. Mark as delivered / Undo
create or replace function public.set_message_delivered(p_request uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare r record; v_prog text; v_tpl uuid; v_kind text; v_ok boolean := false; v_name text;
begin
  if not (has_role('communication') or has_role('admin')) then
    raise exception 'Only the communication coordinator or an admin can mark a message delivered.';
  end if;
  select id, program_name, language, status, start_date, end_date, message_version_id, message_detached into r from requests where id = p_request for update;
  if r.id is null then raise exception 'No such request.'; end if;
  v_prog := regexp_replace(coalesce(r.program_name, ''), '\s*\(Private institution\)\s*$', '', 'i');
  if not exists (select 1 from program_setup where name = v_prog and track_delivery) then
    raise exception 'This program does not track delivery of its message.';
  end if;
  v_name := message_editor_name();
  if coalesce(p_on, false) then
    if r.status <> 'Web updated' then raise exception 'The message can be marked delivered once the request is Web updated.'; end if;
    v_tpl := message_variant_for(r.program_name, r.language, r.start_date, r.end_date);
    select versioning into v_kind from message_templates where id = v_tpl;
    if v_kind = 'monthly' then
      v_ok := exists (select 1 from message_versions where template_id = v_tpl and status = 'approved' and period = to_char(r.start_date, 'YYYY-MM'));
    elsif v_kind = 'rolling' then
      v_ok := not r.message_detached and exists (select 1 from message_versions where id = r.message_version_id and status = 'approved');
    end if;
    if not v_ok then raise exception 'This request has no approved message yet.'; end if;
    update requests set message_delivered_at = now(), message_delivered_by = auth.uid(), message_delivered_by_name = v_name, updated_at = now() where id = p_request;
    insert into request_history (request_id, by_email, by_name, action) values (p_request, auth.jwt() ->> 'email', v_name, 'Message delivered');
  else
    update requests set message_delivered_at = null, message_delivered_by = null, message_delivered_by_name = null, updated_at = now() where id = p_request;
    insert into request_history (request_id, by_email, by_name, action) values (p_request, auth.jwt() ->> 'email', v_name, 'Message moved back to deliver');
  end if;
end $$;

-- the Program setup switch (admin only)
create or replace function public.set_program_track_delivery(p_name text, p_on boolean)
returns void language plpgsql security definer set search_path = public
as $$ begin
  if not has_role('admin') then raise exception 'Only an admin can change this.'; end if;
  update program_setup set track_delivery = coalesce(p_on, false) where name = p_name;
  if not found then raise exception 'No such program.'; end if;
end $$;

revoke all on function public.set_message_delivered(uuid, boolean) from public, anon;
revoke all on function public.set_program_track_delivery(text, boolean) from public, anon;
grant execute on function public.set_message_delivered(uuid, boolean) to authenticated;
grant execute on function public.set_program_track_delivery(text, boolean) to authenticated;

commit;

-- Verification (read-only), after running:
-- select name, track_delivery from program_setup where track_delivery order by name;                                   -- Inner Engineering, Monthly Satsang
-- select count(*) from information_schema.columns where table_name = 'requests' and column_name in ('message_delivered_by','message_delivered_by_name');   -- 2
-- select proname from pg_proc where proname in ('set_message_delivered','set_program_track_delivery');                  -- both
