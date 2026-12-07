-- Films with the same name, like Superman from 2025 and from 1978.
-- Typing the name again counts the next most popular film with that exact title.
-- Only fairly well known films count this way, so a name doesn't dig up obscure shorts.

create or replace function public.fid_alt_film(p_key text, p_mid bigint, p_taken bigint[], p_cat text default 'any') returns bigint
language sql stable security definer set search_path = public as $$
  select case
    when not (p_mid = any (p_taken)) then p_mid
    when not exists (select 1 from film_names where film_id = p_mid and key = p_key and prio = 1) then p_mid
    else coalesce((select f.id from film_names fn join films f on f.id = fn.film_id
                   where fn.key = p_key and fn.prio = 1 and f.votes >= 250 and not (f.id = any (p_taken))
                     and (p_cat = 'any' or public.fid_in_cat(f.id, p_cat))
                   order by f.votes desc limit 1), p_mid)
  end
$$;

-- The same lists for the browser, so the next film counts the moment it's typed.
drop materialized view if exists public.film_alts;
create materialized view public.film_alts as
  select fn.key, array_agg(f.id order by f.votes desc) ids
  from film_names fn join films f on f.id = fn.film_id
  where fn.prio = 1 and f.votes >= 250 and fn.key <> ''
  group by fn.key having count(distinct f.id) > 1;
create unique index if not exists film_alts_key on public.film_alts (key);
revoke all on public.film_alts from anon, authenticated;

create or replace function public.refresh_film_index() returns text
language plpgsql security definer set search_path = public
as $$
declare v text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');
begin
  perform public.fid_clean_names();
  refresh materialized view public.film_keys;
  refresh materialized view public.film_alts;
  insert into fid_meta (k, v) values ('film_index', v) on conflict (k) do update set v = excluded.v;
  return v;
end $$;

create or replace function public.film_index() returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'v', public.film_index_version(),
    'films', (select coalesce(json_agg(json_build_array(id, title)), '[]'::json)
              from (select id, title from film_keys
                    union select f.id, f.title from films f where f.id in (select unnest(ids) from film_alts)) f),
    'keys', (select coalesce(json_agg(json_build_array(key, id, case when wait then 1 else 0 end)), '[]'::json)
             from film_keys),
    'alts', (select coalesce(json_agg(json_build_array(key, ids)), '[]'::json) from film_alts),
    'years', (select coalesce(json_agg(json_build_array(f.id, f.year)), '[]'::json)
              from films f where f.id in (select unnest(ids) from film_alts)))
$$;

revoke execute on function public.fid_alt_film(text, bigint, bigint[], text) from public, anon, authenticated;

create or replace function public.auto_guess(p_game uuid, p_guess text, p_force boolean default false, p_film bigint default null) returns json
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare g games; k text := public.fid_key(p_guess); m record; r json;
begin
  select * into g from games where id = p_game for update;
  if not found then raise exception 'Game not found.'; end if;
  if g.user_id is not null and g.user_id is distinct from auth.uid() then raise exception 'Not your game.'; end if;
  if g.finished_at is not null or now() > g.ends_at + interval '2 seconds' then
    return json_build_object('status', 'over', 'count', g.score);
  end if;
  if length(k) < 1 or length(p_guess) > 200 then return json_build_object('status', 'none', 'count', g.score); end if;
  select null::bigint as film_id, null::text as title, null::int as year, null::int as votes into m;
  if p_film is not null then
    -- the browser matched this film: count it if the typed name belongs to it
    select f.id as film_id, f.title, f.year, f.votes into m
    from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and fn.film_id = p_film limit 1;
    -- the browser's film list can be a little out of date, so allow a close match to that film's names
    if m.film_id is null then
      select f.id as film_id, f.title, f.year, f.votes into m
      from film_names fn join films f on f.id = fn.film_id
      where fn.film_id = p_film
        and (extensions.levenshtein_less_equal(fn.key, k, 3) <= 3 or fn.key like k || '%' or k like fn.key || '%')
      limit 1;
    end if;
  end if;
  if m.film_id is null then
    select f.id as film_id, f.title, f.year, f.votes into m
    from film_names fn join films f on f.id = fn.film_id
    where fn.key = k order by fn.prio, f.votes desc limit 1;
  end if;
  if m.film_id is null then
    if p_film is not null then insert into guess_misses (game, guess, film, status) values (g.id, p_guess, p_film, 'none'); end if;
    return json_build_object('status', 'none', 'count', g.score);
  end if;
  if not p_force and exists (select 1 from film_names fn2 join films f2 on f2.id = fn2.film_id
                            where fn2.key collate "C" > k collate "C" and fn2.key collate "C" < (k || '{') collate "C"
                              and fn2.film_id <> m.film_id and f2.votes >= m.votes / 10) then
    return json_build_object('status', 'wait', 'count', g.score);
  end if;
  -- typed the name of a film you already have: count the next film with the same name, if there is one
  if m.film_id = any (g.found_ids) then
    select f.id as film_id, f.title, f.year, f.votes into m from films f where f.id = public.fid_alt_film(k, m.film_id, g.found_ids);
  end if;
  if m.film_id = any (g.found_ids) then
    if p_film is not null and p_film <> m.film_id then insert into guess_misses (game, guess, film, status, server_film) values (g.id, p_guess, p_film, 'dup', m.film_id); end if;
    return json_build_object('status', 'dup', 'title', m.title, 'year', m.year, 'count', g.score);
  end if;
  update games set found_ids = found_ids || m.film_id, score = score + 1, guesses = guesses + 1 where id = g.id;
  return json_build_object('status', 'ok', 'title', m.title, 'year', m.year, 'count', g.score + 1);
end $$;

create or replace function public.submit_guess(p_game uuid, p_guess text) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare g games; m record;
begin
  select * into g from games where id = p_game for update;
  if not found then raise exception 'Game not found.'; end if;
  if g.user_id is not null and g.user_id is distinct from auth.uid() then raise exception 'Not your game.'; end if;
  if g.finished_at is not null or now() > g.ends_at + interval '2 seconds' or g.guesses >= 5000 then
    return json_build_object('status', 'over', 'count', g.score);
  end if;
  update games set guesses = guesses + 1 where id = g.id;
  if length(coalesce(p_guess, '')) > 200 then return json_build_object('status', 'none', 'count', g.score); end if;
  select * into m from public.fid_match(p_guess);
  if m.film_id is null then
    return json_build_object('status', 'none', 'count', g.score);
  end if;
  if m.film_id = any (g.found_ids) then
    select f.id as film_id, f.title, f.year into m from films f where f.id = public.fid_alt_film(public.fid_key(p_guess), m.film_id, g.found_ids);
  end if;
  if m.film_id = any (g.found_ids) then
    return json_build_object('status', 'dup', 'title', m.title, 'year', m.year, 'count', g.score);
  end if;
  update games set found_ids = found_ids || m.film_id, score = score + 1 where id = g.id;
  return json_build_object('status', 'ok', 'title', m.title, 'year', m.year, 'count', g.score + 1);
end $$;

create or replace function public.room_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; k text := public.fid_key(p_guess); mid bigint; mt text; mate text; tn int; taken bigint[];
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' then return json_build_object('status', 'over'); end if;
  if r.mode = 'imposter' then return json_build_object('status', 'wait'); end if;
  if now() < r.started_at then return json_build_object('status', 'notyet'); end if;
  if me.out_at is not null or me.left_game then return json_build_object('status', 'out'); end if;
  if r.mode = 'turns' and r.turn <> me.id then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then return json_build_object('status', 'none'); end if;
  if p_film is not null then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and fn.film_id = p_film limit 1;
  end if;
  if r.category <> 'any' and (mid is null or not public.fid_in_cat(mid, r.category)) then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and public.fid_in_cat(f.id, r.category) order by fn.prio, f.votes desc limit 1;
  end if;
  if mid is null then select x.film_id, x.title into mid, mt from public.fid_match(p_guess) x limit 1; end if;
  if mid is null then return json_build_object('status', 'none'); end if;
  if not public.fid_in_cat(mid, r.category) then return json_build_object('status', 'notcat', 'title', mt); end if;
  -- another film with the same name, if this one is already taken
  if r.mode = 'race' then
    taken := me.found_ids || coalesce((select array_agg(x) from room_players q, unnest(q.found_ids) x where r.teams and q.room = r.id and q.team = me.team and q.id <> me.id), '{}');
  else
    taken := coalesce((select array_agg(x) from room_players q, unnest(q.found_ids) x where q.room = r.id), '{}');
  end if;
  if mid = any (taken) then
    mid := public.fid_alt_film(k, mid, taken, r.category);
    select title into mt from films where id = mid;
  end if;
  if r.mode = 'race' then
    if mid = any (me.found_ids) then return json_build_object('status', 'dup', 'title', mt); end if;
    if r.teams then
      select name into mate from room_players where room = r.id and team = me.team and id <> me.id and mid = any (found_ids) limit 1;
      if mate is not null then return json_build_object('status', 'teamdup', 'title', mt, 'by', mate); end if;
    end if;
    update room_players set found_ids = found_ids || mid where id = me.id;
    if r.teams then
      select count(distinct f) into tn from room_players q, unnest(q.found_ids) f where q.room = r.id and q.team = me.team;
    end if;
    return json_build_object('status', 'ok', 'title', mt, 'count', coalesce(tn, coalesce(array_length(me.found_ids, 1), 0) + 1));
  end if;
  if exists (select 1 from room_players where room = r.id and mid = any (found_ids)) then
    return json_build_object('status', 'taken', 'title', mt,
      'by', (select name from room_players where room = r.id and mid = any (found_ids) limit 1), 'mine', mid = any (me.found_ids));
  end if;
  update room_players set found_ids = found_ids || mid where id = me.id;
  update rooms set log = log || jsonb_build_object('p', me.id, 't', mt),
    turn = public.fid_room_next(r.id, me.id), turn_ends_at = now() + make_interval(secs => r.seconds)
  where id = r.id;
  return json_build_object('status', 'ok', 'title', mt);
end $function$;
