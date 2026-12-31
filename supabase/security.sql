-- Spam limits and the admin log. Run last: it adds a line to functions made by the other files, so run it again after any of those.

-- ---------- spam limits ----------
-- Counts how often one player, or one guest's connection, does something. Guests are counted by a scrambled address that's deleted once the time is up.
create unlogged table if not exists public.rate_hits (k text primary key, n int not null, ends timestamptz not null);
create index if not exists rate_hits_ends on public.rate_hits (ends);
alter table public.rate_hits enable row level security; revoke all on public.rate_hits from anon, authenticated;
insert into public.fid_meta (k, v) values ('salt', gen_random_uuid()::text || gen_random_uuid()::text) on conflict do nothing;
-- p_guest is higher because a whole school or house can share one connection
create or replace function public.fid_limit(p_what text, p_max int, p_guest int, p_secs int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare u uuid := auth.uid(); h json := nullif(current_setting('request.headers', true), '')::json; ip text; who text; c int;
begin
  if u is not null then who := u::text;
  else
    ip := coalesce(h->>'cf-connecting-ip', btrim(split_part(h->>'x-forwarded-for', ',', 1)));
    if coalesce(ip, '') = '' then return; end if;
    who := encode(sha256(convert_to((select v from fid_meta where k = 'salt') || ip, 'UTF8')), 'hex');
  end if;
  delete from rate_hits where k in (select k from rate_hits where ends < now() limit 50 for update skip locked);
  insert into rate_hits as r (k, n, ends) values (p_what || ':' || who, 1, now() + make_interval(secs => p_secs))
    on conflict (k) do update set n = case when r.ends < now() then 1 else r.n + 1 end, ends = case when r.ends < now() then excluded.ends else r.ends end returning n into c;
  if c > (case when u is null then p_guest else p_max end) then raise exception 'That''s a bit fast. Wait a moment and try again.'; end if;
end $$;
do $$ declare r record; d text;
begin
  for r in select p.oid, x.* from (values ('start_game', 20, 90, 60), ('start_daily', 10, 60, 60), ('offline_game', 200, 200, 3600), ('room_create', 15, 60, 300), ('room_join', 40, 150, 60), ('room_invite', 60, 60, 600),
      ('send_friend_request', 40, 40, 3600), ('market_list', 100, 100, 600), ('market_offer', 60, 60, 600), ('auction_start', 60, 60, 3600)) x(fn, mx, guest, secs)
    join pg_proc p on p.proname = x.fn and p.pronamespace = 'public'::regnamespace loop
    d := pg_get_functiondef(r.oid);
    if d !~ 'fid_limit' then execute regexp_replace(d, '\nbegin\n', format(E'\nbegin\n  perform public.fid_limit(%L, %s, %s, %s);\n', r.fn, r.mx, r.guest, r.secs)); end if;
  end loop;
end $$;

-- ---------- admin log ----------
-- Everything done on the admin page, kept for good. Nothing on the site can change or delete it.
create table if not exists public.admin_log (id bigint generated always as identity primary key, at timestamptz not null default now(), who uuid references public.profiles(id) on delete set null, what text not null, info json, device text, session text);
create index if not exists admin_log_session on public.admin_log (session, what);
alter table public.admin_log enable row level security; revoke all on public.admin_log from anon, authenticated;
create or replace function public.fid_log(p_what text, p_info json default null) returns void
language sql volatile security definer set search_path = public as $$
  insert into admin_log (who, what, info, device, session) values (auth.uid(), p_what, p_info, left(nullif(current_setting('request.headers', true), '')::json->>'user-agent', 300), nullif(current_setting('request.jwt.claims', true), '')::json->>'session_id');
$$;
-- One line for each sign in that reaches the admin page, however they got to it
create or replace function public.fid_log_open() returns void
language plpgsql volatile security definer set search_path = public as $$
declare s text := nullif(current_setting('request.jwt.claims', true), '')::json->>'session_id';
begin
  if not exists (select 1 from admin_log where what = 'open' and who = auth.uid() and session is not distinct from s and at > now() - interval '12 hours') then perform public.fid_log('open'); end if;
end $$;
do $$ declare r record; d text; guard text := '  perform public.fid_require_admin();'; args text;
begin
  for r in select p.oid, p.proname, p.proargnames from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
      ('admin_add_alias', 'admin_remove_alias', 'admin_set_blocked_term', 'admin_remove_blocked_term', 'admin_set_ban', 'admin_rename', 'admin_delete_scores', 'admin_reset_board', 'admin_set_report') loop
    d := pg_get_functiondef(r.oid);
    if d !~ 'fid_log' then
      select string_agg(format('%L, %I', a, a), ', ') into args from unnest(r.proargnames) a;
      execute replace(d, guard, guard || format(E'\n  perform public.fid_log(%L, json_build_object(%s));', substr(r.proname, 7), args));
    end if;
  end loop;
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_stats', 'admin_find_players', 'admin_reports') loop
    d := pg_get_functiondef(r.oid);
    if d !~ 'fid_log' then execute replace(replace(d, ' STABLE SECURITY DEFINER', ' SECURITY DEFINER'), guard, guard || E'\n  perform public.fid_log_open();'); end if;
  end loop;
end $$;
create or replace function public.fid_admin_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin and (tg_op = 'INSERT' or not old.is_admin) then perform public.fid_log('made_admin', json_build_object('p_username', new.username));
  elsif tg_op = 'UPDATE' and old.is_admin and not new.is_admin then perform public.fid_log('not_admin', json_build_object('p_username', new.username)); end if;
  return new;
end $$;
create or replace trigger admin_changed after insert or update of is_admin on public.profiles for each row execute function public.fid_admin_changed();
create or replace function public.admin_log_list(p_offset int default 0) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.fid_require_admin();
  return (select coalesce(json_agg(json_build_object('at', l.at, 'who', p.username, 'what', l.what, 'info', l.info, 'device', l.device,
      'film', (select title from films where id = (l.info->>'p_film')::bigint), 'player', (select t.username from reports r join profiles t on t.id = r.reported where r.id = (l.info->>'p_id')::bigint)) order by l.id desc), '[]'::json)
    from (select * from admin_log order by id desc offset greatest(p_offset, 0) limit 50) l left join profiles p on p.id = l.who);
end $$;
revoke execute on function public.fid_limit(text, int, int, int), public.fid_log(text, json), public.fid_log_open(), public.fid_admin_changed() from public, anon, authenticated;
revoke execute on function public.admin_log_list(int), public.admin_find_players(text, text, int) from public, anon;
grant execute on function public.admin_log_list(int), public.admin_find_players(text, text, int) to authenticated;
