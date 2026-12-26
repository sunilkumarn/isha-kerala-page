-- 189: more than one creative, at every stage. Run by hand, on staging first, BEFORE the code of the same commit. Needs 183. Safe to run
--      more than once. No data is changed.
--
-- Until now links could be added only while the creative was with its maker: once one link had gone for review, been approved or been
-- delivered (also after "Request changes"), no other creative could be added. The change, in creative_action only:
--   - add_link works at every stage, for the same people (the creative coordinator, and the maker on their own creatives);
--       under review: the link is added, the creative stays under review;
--       approved or delivered, added by the coordinator: added at once, nothing else changes;
--       approved or delivered, added by the maker: the creative goes for review again WITH the links it has, so nothing is shown unapproved;
--   - remove_link also works under review (coordinator and maker) and after approval (coordinator only), but never takes the last link;
--   - "Request changes" can name the files that need the change (p_url, one link per line): only those leave the list and stay with the
--       note, the others stay in the list. Called without them, it works as in 183;
--   - additions and removals after the first review are written in the request's history; the limit is 50 links instead of 12.
-- Everything else in creative_action is as 183 left it.
--
-- It stops, changing nothing, if the live function is not the one from 183 (or this one).

begin;

do $do$
declare f record; v_body text; v_now text;
begin
  select p.oid, pg_get_function_identity_arguments(p.oid) as ident, pg_get_function_arguments(p.oid) as args,
         pg_get_function_result(p.oid) as res, p.prosecdef as secdef, p.prosrc as src into f
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'creative_action';
  if f.ident is null then raise exception 'Stopped, nothing changed: public.creative_action was not found.'; end if;
  if f.ident <> 'p_request uuid, p_action text, p_text text, p_url text, p_idx integer' or f.res <> 'void' or not f.secdef then
    raise exception 'Stopped, nothing changed: creative_action is (%) returns % security definer=%, which is not what this file expects.', f.ident, f.res, f.secdef;
  end if;

  v_body := $body$
declare r requests%rowtype; me text := auth.jwt()->>'email'; links jsonb; nm text; keep jsonb; back jsonb; coord boolean; vol boolean; pn text; pe text; who text;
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
    -- 189: more creatives can be added at every stage; after approval only the coordinator takes one out
    if p_action = 'remove_link' and r.creative_state in ('Ready','Shared') and not coord then raise exception 'Only the creative coordinator can remove a creative that is approved or delivered'; end if;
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
    if jsonb_array_length(coalesce(links, '[]'::jsonb)) >= 50 then raise exception 'A request can hold up to 50 links'; end if;
    nm := left(coalesce(nullif(btrim(p_text),''), 'Creative'), 100);
    -- 189: the maker's addition to an approved or delivered creative goes for review again, with the links it already has;
    -- the coordinator approves creatives, so the coordinator's own addition changes nothing else
    update requests set creative_links = coalesce(links, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('name', nm, 'url', btrim(p_url), 'by', me, 'added', now())),
      creative_state = case when r.creative_state in ('Ready','Shared') and not coord then 'Review' else r.creative_state end,
      creative_delivered_at = case when r.creative_state = 'Shared' and not coord then null else r.creative_delivered_at end,
      updated_at = now() where id = p_request;
    if r.creative_state in ('Review','Ready','Shared') then
      insert into request_history(request_id, by_email, action) values (p_request, me,
        'Creative added' || case when r.creative_state = 'Shared' then ' after delivery' else '' end || ': ' || nm || case when r.creative_state in ('Ready','Shared') and not coord then ' (sent for review)' else '' end);
    end if;
  elsif p_action = 'remove_link' then
    if p_idx is null or p_idx < 0 or p_idx >= jsonb_array_length(links) then raise exception 'Link not found'; end if;
    if r.creative_state in ('Review','Ready','Shared') and jsonb_array_length(links) = 1 then raise exception 'This is the only link. Add the new one first, then remove this one'; end if;
    update requests set creative_links = links - p_idx, updated_at = now() where id = p_request;
    if r.creative_state in ('Ready','Shared') then
      insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative removed: ' || coalesce(links -> p_idx ->> 'name', 'Creative'));
    end if;
  elsif p_action = 'review' then
    if jsonb_array_length(links) = 0 then raise exception 'Add at least one link first'; end if;
    if r.creative_state is not null and r.creative_state <> 'Assigned' then raise exception 'This creative is already %', lower(r.creative_state); end if;
    update requests set creative_state = 'Review',
      creative_changes = coalesce((select jsonb_agg(case when (x->>'done') = 'true' then x else x || '{"done": true}'::jsonb end) from jsonb_array_elements(r.creative_changes) x), '[]'::jsonb),
      updated_at = now() where id = p_request;
    insert into request_history(request_id, by_email, action) values (p_request, me, 'Creative sent for review');
  elsif p_action = 'changes' then
    if nullif(btrim(coalesce(p_text,'')), '') is null then raise exception 'Say what needs to change'; end if;
    -- a delivered creative ('Shared') can be sent back too
    if r.creative_state is null or r.creative_state not in ('Review','Ready','Shared') then raise exception 'Only a creative that is under review, ready or delivered can be sent back'; end if;
    who := coalesce((select nullif(btrim(full_name),'') from app_users where lower(email)=lower(me)), me);
    links := coalesce(links, '[]'::jsonb);
    -- 189: p_url names the files that need the change, one link per line. They leave the list and stay with the note; the others stay
    -- in the list. Without p_url it works as in 183: before delivery every link stays, after delivery every link goes with the note.
    if nullif(btrim(coalesce(p_url, '')), '') is null then
      back := case when r.creative_state = 'Shared' then links else '[]'::jsonb end;
      keep := case when r.creative_state = 'Shared' then '[]'::jsonb else links end;
    else
      select coalesce(jsonb_agg(x order by n) filter (where x->>'url' = any (regexp_split_to_array(btrim(p_url), '\s+'))), '[]'::jsonb),
             coalesce(jsonb_agg(x order by n) filter (where not coalesce(x->>'url' = any (regexp_split_to_array(btrim(p_url), '\s+')), false)), '[]'::jsonb)
        into back, keep from jsonb_array_elements(links) with ordinality e(x, n);
      if jsonb_array_length(back) = 0 then raise exception 'The selected files are not on this creative any more. Reload the page and select again'; end if;
    end if;
    update requests set creative_state = 'Assigned', creative_links = keep, creative_delivered_at = null,
      creative_changes = coalesce(r.creative_changes, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('by', who, 'note', left(btrim(p_text), 500), 'at', now(), 'done', false)
        || case when jsonb_array_length(back) > 0 or r.creative_state = 'Shared' then jsonb_build_object('previous_links', back) else '{}'::jsonb end
        || case when r.creative_state = 'Shared' then jsonb_build_object('after_delivery', true, 'delivered_at', r.creative_delivered_at) else '{}'::jsonb end),
      updated_at = now() where id = p_request;
    if r.creative_state = 'Shared' then
      insert into request_history(request_id, by_email, by_name, action, changes)
      values (p_request, me, who, 'Creative sent back after delivery: ' || left(btrim(p_text), 300),
              jsonb_build_object('delivered_at', r.creative_delivered_at, 'previous_links', back));
    else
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

  -- spacing is ignored, so how the earlier file was pasted does not matter
  v_now := md5(regexp_replace(f.src, '\s+', '', 'g'));
  if v_now <> 'ab3d0afcc00e7a9de2187fc9bddf1343' and v_now <> md5(regexp_replace(v_body, '\s+', '', 'g')) then
    raise exception 'Stopped, nothing changed: creative_action is not the version from sql/183. Its fingerprint is %.', v_now;
  end if;

  -- the same header as now (pg_get_function_arguments keeps every default), with the new body
  execute format('create or replace function public.creative_action(%s) returns void language plpgsql security definer set search_path = public as %L',
                 f.args, v_body);
end
$do$;

commit;

-- Result: true means it is in place.
select position('sent for review)' in prosrc) > 0 as more_creatives_in_place from pg_proc where proname = 'creative_action';
