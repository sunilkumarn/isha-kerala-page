-- 183: "Request changes" also on a DELIVERED creative. Replaces 182, which failed on staging and changed nothing
--      ("cannot remove parameter defaults from existing function": the live creative_action has default values on some of its
--      arguments, which 182 did not repeat). Do NOT run 182; run this one. Run by hand, on staging first. Safe to run more than once.
--
-- Same change as 182: creative_action('changes') also accepts a delivered creative (creative_state 'Shared'), by the same people
-- (creative coordinator, admin). A delivered creative sent back:
--   - returns to the person making it (creative_state 'Assigned'), with the note saved for them;
--   - loses its delivered links (creative_links empty, creative_delivered_at cleared), so the reworked version needs fresh links before
--     review; the old links stay with the note (previous_links, delivered_at) and in the history line's changes;
--   - writes the history line "Creative sent back after delivery: <note>" with who did it.
-- The announcement message's delivered status is not touched. Everything else in creative_action is as it was.
--
-- How it differs from 182: the function is rebuilt with the LIVE argument list, defaults included (read from the database), so nothing
-- about how it is called changes. It still stops, changing nothing, if the live function is not the expected one.

begin;

do $do$
declare f record; v_body text;
begin
  select p.oid, pg_get_function_identity_arguments(p.oid) as ident, pg_get_function_arguments(p.oid) as args,
         pg_get_function_result(p.oid) as res, p.prosecdef as secdef into f
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'creative_action';
  if f.ident is null then raise exception 'Stopped, nothing changed: public.creative_action was not found.'; end if;
  if f.ident <> 'p_request uuid, p_action text, p_text text, p_url text, p_idx integer' or f.res <> 'void' or not f.secdef then
    raise exception 'Stopped, nothing changed: creative_action is (%) returns % security definer=%; this file expects (p_request uuid, p_action text, p_text text, p_url text, p_idx integer) returns void security definer.',
      f.ident, f.res, f.secdef;
  end if;

  v_body := $body$
declare r requests%rowtype; me text := auth.jwt()->>'email'; links jsonb; coord boolean; vol boolean; pn text; pe text; who text;
begin
  select * into r from requests where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  coord := has_role('creative_coordinator');
  vol := has_role('creative_volunteer') and lower(coalesce(r.creative_assignee_email, '')) = lower(me);
  if p_action = 'shared' then
    if not (coord or vol) then raise exception 'Only the creative team can mark a creative delivered'; end if;
  elsif p_action = 'unshare' then
    if not coord then raise exception 'You are not allowed to do this'; end if;
  elsif p_action in ('msg_delivered','msg_undo') then
    if not has_role('communication') then raise exception 'Only the communication coordinator can do this'; end if;
  elsif p_action in ('add_link','remove_link','review') then
    if not (coord or vol) then raise exception 'You are not allowed to do this'; end if;
    if p_action <> 'review' and r.creative_state is not null and r.creative_state <> 'Assigned' then raise exception 'Links can only be changed before the creative goes for review'; end if;
  elsif not coord then raise exception 'You are not allowed to do this'; end if;
  if r.status not in ('Awaiting Web Update','Web updated','Central') and p_action in ('assign','add_link','review') then
    raise exception 'Creatives can be added once the program is confirmed and ready for web update';
  end if;
  links := r.creative_links;

  if p_action = 'assign' then
    select coalesce(nullif(btrim(u.full_name), ''), u.email), u.email into pn, pe from app_users u
      where lower(u.email) = lower(btrim(coalesce(p_text, ''))) and u.active and 'creative_volunteer' = any (u.roles);
    if pe is null then raise exception 'Pick a creative volunteer from the list'; end if;
    update requests set creative_assignee = pn, creative_assignee_email = pe, creative_state = coalesce(creative_state, 'Assigned'), updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative assigned to ' || pn);
  elsif p_action = 'add_link' then
    if p_url !~* '^https?://[^\s]+$' then raise exception 'Paste a full link that starts with http:// or https://'; end if;
    if jsonb_array_length(links) >= 12 then raise exception 'A request can hold up to 12 links'; end if;
    update requests set creative_links = links || jsonb_build_array(jsonb_build_object('name', left(coalesce(nullif(btrim(p_text),''), 'Creative'), 100), 'url', btrim(p_url), 'by', me, 'added', now())), updated_at = now() where id = p_request;
  elsif p_action = 'remove_link' then
    if p_idx is null or p_idx < 0 or p_idx >= jsonb_array_length(links) then raise exception 'Link not found'; end if;
    update requests set creative_links = links - p_idx, updated_at = now() where id = p_request;
  elsif p_action = 'review' then
    if jsonb_array_length(links) = 0 then raise exception 'Add at least one link first'; end if;
    if r.creative_state is not null and r.creative_state <> 'Assigned' then raise exception 'This creative is already %', lower(r.creative_state); end if;
    update requests set creative_state = 'Review',
      creative_changes = coalesce((select jsonb_agg(case when (x->>'done') = 'true' then x else x || '{"done": true}'::jsonb end) from jsonb_array_elements(r.creative_changes) x), '[]'::jsonb),
      updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative sent for review');
  elsif p_action = 'changes' then
    if nullif(btrim(coalesce(p_text,'')), '') is null then raise exception 'Say what needs to change'; end if;
    -- 182: a delivered creative ('Shared') can be sent back too
    if r.creative_state is null or r.creative_state not in ('Review','Ready','Shared') then raise exception 'Only a creative that is under review, ready or delivered can be sent back'; end if;
    who := coalesce((select nullif(btrim(full_name),'') from app_users where lower(email)=lower(me)), me);
    if r.creative_state = 'Shared' then
      -- back to the person making it, without the delivered links (the new version gets fresh ones); the old links stay with the note
      update requests set creative_state = 'Assigned', creative_links = '[]'::jsonb, creative_delivered_at = null,
        creative_changes = coalesce(r.creative_changes, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('by', who, 'note', left(btrim(p_text), 500), 'at', now(), 'done', false,
          'after_delivery', true, 'delivered_at', r.creative_delivered_at, 'previous_links', coalesce(r.creative_links, '[]'::jsonb))),
        updated_at = now() where id = p_request;
      insert into request_history(request_id, by_email, by_name, action, changes)
      values (p_request, me, who, 'Creative sent back after delivery: ' || left(btrim(p_text), 300),
              jsonb_build_object('delivered_at', r.creative_delivered_at, 'previous_links', coalesce(r.creative_links, '[]'::jsonb)));
    else
      update requests set creative_state = 'Assigned',
        creative_changes = r.creative_changes || jsonb_build_array(jsonb_build_object('by', who, 'note', left(btrim(p_text), 500), 'at', now(), 'done', false)),
        updated_at = now() where id = p_request;
      insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative sent back: ' || left(btrim(p_text), 300));
    end if;
  elsif p_action = 'ready' then
    if r.creative_state is distinct from 'Review' then raise exception 'Only a creative under review can be approved'; end if;
    update requests set creative_state = 'Ready', updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative approved, ready to deliver');
  elsif p_action = 'reopen' then
    if r.creative_state not in ('Review','Ready') then raise exception 'Nothing to reopen'; end if;
    update requests set creative_state = 'Assigned', updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative reopened for changes');
  elsif p_action = 'unshare' then
    if r.creative_state is distinct from 'Shared' then raise exception 'This is not marked as shared'; end if;
    update requests set creative_state = 'Ready', creative_delivered_at = null, updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative moved back to confirmed');
  elsif p_action = 'shared' then
    if r.creative_state is distinct from 'Ready' then raise exception 'Only a confirmed creative can be marked delivered'; end if;
    update requests set creative_state = 'Shared', creative_delivered_at = now(), updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative delivered');
  elsif p_action = 'msg_delivered' then
    if r.creative_state not in ('Ready','Shared') then raise exception 'The creative is not confirmed yet'; end if;
    update requests set message_delivered_at = now(), updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Message delivered');
  elsif p_action = 'msg_undo' then
    update requests set message_delivered_at = null, updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Message moved back to deliver');
  else
    raise exception 'Unknown action';
  end if;
end
$body$;

  -- the same header as now (pg_get_function_arguments keeps every default), with 182's body
  execute format('create or replace function public.creative_action(%s) returns void language plpgsql security definer set search_path = public as %L',
                 f.args, v_body);
end
$do$;

commit;

-- Verification (read-only), after running:
-- select pg_get_function_arguments(oid) as args, position('''Shared''' in prosrc) > 0 and position('after_delivery' in prosrc) > 0 as rework_after_delivery
--   from pg_proc where proname = 'creative_action';   -- the same arguments as before (with their defaults), and true
