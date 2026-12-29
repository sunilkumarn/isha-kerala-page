-- READ ONLY: one select, it changes nothing. Run it in the STAGING SQL editor. The result is one cell of text: copy all of it and send it.
-- It writes out how the WhatsApp groups and Mandala Home parts are built on staging (tables, rules, functions; no groups, names or links),
-- because the files that made them were run by hand and are not in the project.
with t as (
  select c.oid, c.relname, c.relrowsecurity, c.relacl from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'wa\_%'
), f as (
  select p.oid, p.proname, p.proacl, pg_get_functiondef(p.oid) as def, 'public.' || quote_ident(p.proname) || '(' || pg_get_function_identity_arguments(p.oid) || ')' as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f'
     and (p.prosrc ~* '\mwa_|mandala|group_contact' or p.proname ~* '^wa_|mandala|group_contact|group_count|supporters')
), line(part, k, txt) as (
  select 1, relname, 'create table if not exists public.' || quote_ident(relname) || ' (' || E'\n  ' ||
    (select string_agg(quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attidentity <> '' then ' generated ' || case a.attidentity when 'a' then 'always' else 'by default' end || ' as identity' else coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '') end || case when a.attnotnull then ' not null' else '' end, E',\n  ' order by a.attnum)
       from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped) || E'\n);' from t
  union all select case when c.contype in ('p', 'u') then 2 when c.contype = 'c' then 3 else 4 end, t.relname || c.conname, 'alter table public.' || quote_ident(t.relname) || ' add constraint ' || quote_ident(c.conname) || ' ' || pg_get_constraintdef(c.oid) || ';'
    from pg_constraint c join t on t.oid = c.conrelid where c.contype in ('p', 'u', 'c', 'f')
  union all select 5, i.indexrelid::regclass::text, pg_get_indexdef(i.indexrelid) || ';' from pg_index i join t on t.oid = i.indrelid where not exists (select 1 from pg_constraint c where c.conindid = i.indexrelid)
  union all select 6, relname, 'alter table public.' || quote_ident(relname) || case when relrowsecurity then ' enable' else ' disable' end || ' row level security;' from t
  union all select 7, t.relname, '-- rights on ' || t.relname || ': ' || coalesce(t.relacl::text, 'default') from t
  union all select 8, f.sig, rtrim(f.def, E'\n ') || ';' from f
  union all select 9, f.sig, '-- rights on ' || f.sig || ': ' || coalesce(f.proacl::text, 'default') from f
  union all select 10, p.tablename || p.policyname, 'create policy ' || quote_ident(p.policyname) || ' on public.' || quote_ident(p.tablename) || ' as ' || lower(p.permissive) || ' for ' || lower(p.cmd) || ' to ' || array_to_string(p.roles, ', ') || coalesce(' using (' || p.qual || ')', '') || coalesce(' with check (' || p.with_check || ')', '') || ';'
    from pg_policies p where p.schemaname = 'public' and (p.tablename like 'wa\_%' or coalesce(p.qual, '') || coalesce(p.with_check, '') ~* 'mandala|group_contact')
  union all select 11, g.tgname, pg_get_triggerdef(g.oid) || ';' from pg_trigger g where not g.tgisinternal and (g.tgrelid in (select oid from t) or g.tgfoid in (select oid from f))
)
select string_agg(txt, E'\n\n' order by part, k) as send_all_of_this from line;
