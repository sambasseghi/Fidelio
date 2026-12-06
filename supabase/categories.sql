-- Friends leaderboard, room categories and guess counts.
-- Applied live as the migrations friends_leaderboard, film_lists_best_picture,
-- room_categories and film_popularity_and_room_category_state.
-- The Best Picture winners themselves live in film_lists (list = 'best_picture'),
-- matched to films by title and release year.

create table if not exists public.film_lists (
  list text not null,
  film_id bigint not null references public.films(id) on delete cascade,
  primary key (list, film_id)
);
alter table public.film_lists enable row level security;

alter table public.rooms add column if not exists category text not null default 'any';
create index if not exists games_found_ids_gin on public.games using gin (found_ids);
create index if not exists room_players_found_ids_gin on public.room_players using gin (found_ids);

-- Categories -------------------------------------------------------------

create or replace function public.fid_cat_ok(p_cat text) returns boolean
language sql immutable set search_path to 'public' as $function$
  select p_cat in ('any', 'best_picture', 'classic')
      or p_cat ~ '^decade:(1970|1980|1990|2000|2010|2020)$'
      or p_cat in ('genre:Action', 'genre:Adventure', 'genre:Animation', 'genre:Comedy', 'genre:Crime', 'genre:Documentary',
                   'genre:Drama', 'genre:Family', 'genre:Fantasy', 'genre:History', 'genre:Horror', 'genre:Music',
                   'genre:Mystery', 'genre:Romance', 'genre:Science Fiction', 'genre:Thriller', 'genre:War', 'genre:Western')
$function$;

create or replace function public.fid_in_cat(p_film bigint, p_cat text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select case
    when p_cat = 'any' then true
    when p_cat = 'best_picture' then exists (select 1 from film_lists where list = 'best_picture' and film_id = p_film)
    when p_cat = 'classic' then exists (select 1 from films where id = p_film and year < 1970)
    when p_cat like 'decade:%' then exists (select 1 from films where id = p_film and year >= substr(p_cat, 8)::int and year < substr(p_cat, 8)::int + 10)
    when p_cat like 'genre:%' then exists (select 1 from films where id = p_film and genres @> array[substr(p_cat, 7)])
    else false end
$function$;

create or replace function public.fid_cat_ids(p_cat text) returns bigint[]
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(array_agg(id), '{}') from films f where
    case
      when p_cat = 'best_picture' then exists (select 1 from film_lists l where l.list = 'best_picture' and l.film_id = f.id)
      when p_cat = 'classic' then f.year < 1970
      when p_cat like 'decade:%' then f.year >= substr(p_cat, 8)::int and f.year < substr(p_cat, 8)::int + 10
      when p_cat like 'genre:%' then f.genres @> array[substr(p_cat, 7)]
      else false end
$function$;

-- Rooms --------------------------------------------------------------------

drop function if exists public.room_create(text, int, text, text, int);
create or replace function public.room_create(p_mode text, p_seconds integer, p_token text default null, p_name text default null, p_avatar integer default 0, p_category text default 'any')
returns json language plpgsql security definer set search_path to 'public' as $function$
declare u uuid := auth.uid(); r rooms; me room_players; th text := md5(coalesce(p_token, ''));
begin
  if p_mode not in ('race', 'turns') then raise exception 'Unknown game mode.'; end if;
  if p_mode = 'race' and (p_seconds < 30 or p_seconds > 3600) then raise exception 'Head to head games can be 30 seconds to 60 minutes.'; end if;
  if p_mode = 'turns' and (p_seconds < 5 or p_seconds > 300) then raise exception 'Turns can be 5 seconds to 5 minutes.'; end if;
  if not public.fid_cat_ok(coalesce(p_category, 'any')) then raise exception 'Unknown category.'; end if;
  if (select count(*) from room_players p join rooms x on x.id = p.room
      where x.created_at > now() - interval '10 minutes' and p.joined_at = (select min(joined_at) from room_players where room = x.id)
        and ((u is not null and p.user_id = u) or (u is null and p.token_hash = th))) >= 6 then
    raise exception 'You''ve made a lot of rooms. Try again in a few minutes.';
  end if;
  insert into rooms (code, mode, seconds, category) values (public.fid_room_code(), p_mode, p_seconds, coalesce(p_category, 'any')) returning * into r;
  me := public.fid_room_add(r.id, p_token, p_name, p_avatar);
  update rooms set host = me.id where id = r.id;
  return json_build_object('id', r.id, 'code', r.code);
end $function$;

create or replace function public.room_category_ids(p_room uuid, p_token text default null) returns bigint[]
language plpgsql stable security definer set search_path to 'public' as $function$
declare r rooms; me room_players;
begin
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.category = 'any' then return null; end if;
  return public.fid_cat_ids(r.category);
end $function$;

create or replace function public.room_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; k text := public.fid_key(p_guess); mid bigint; mt text;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' then return json_build_object('status', 'over'); end if;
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
  if r.mode = 'race' then
    if mid = any (me.found_ids) then return json_build_object('status', 'dup', 'title', mt); end if;
    update room_players set found_ids = found_ids || mid where id = me.id;
    return json_build_object('status', 'ok', 'title', mt, 'count', coalesce(array_length(me.found_ids, 1), 0) + 1);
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

create or replace function public.room_state(p_room uuid, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; done boolean;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  done := r.status = 'finished';
  return json_build_object(
    'id', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds, 'status', r.status, 'category', r.category,
    'server_now', now(), 'started_at', r.started_at, 'ends_at', r.ends_at, 'turn', r.turn, 'turn_ends_at', r.turn_ends_at,
    'me', me.id, 'host', r.host, 'signed_in', me.user_id is not null,
    'players', (select coalesce(json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'avatar', p.avatar, 'guest', p.user_id is null, 'seat', p.seat,
        'out', p.out_at is not null, 'left', p.left_game, 'place', p.place,
        'count', case when done or r.mode = 'turns' or p.id = me.id then coalesce(array_length(p.found_ids, 1), 0) end,
        'films', case when done then public.fid_titles(p.found_ids) end,
        'record', case when done and me.user_id is not null and p.user_id is not null and p.user_id <> me.user_id
                         and public.fid_are_friends(me.user_id, p.user_id) then public.fid_pair_record(me.user_id, p.user_id) end
      ) order by coalesce(p.seat, 99), p.joined_at), '[]'::json) from room_players p where p.room = r.id),
    'mine', public.fid_titles(me.found_ids),
    'log', case when r.mode = 'turns' then
      (select coalesce(json_agg(json_build_object('p', e->>'p', 't', e->>'t') order by n), '[]'::json)
       from jsonb_array_elements(r.log) with ordinality j(e, n)) end);
end $function$;

-- Leaderboard with a friends only switch ------------------------------------

drop function if exists public.leaderboard(int, text, int, int, text);
create or replace function public.leaderboard(p_mode integer, p_country text default null, p_offset integer default 0, p_limit integer default 50, p_search text default null, p_friends boolean default false)
returns table(rank bigint, username text, avatar integer, country text, score integer, is_me boolean, is_friend boolean, streak integer)
language sql stable security definer set search_path to 'public' as $function$
  with b as (
    select bs.user_id, bs.score, p.username, p.avatar, p.country, p.show_country, public.fid_streak(p) as streak,
           row_number() over (order by bs.score desc, bs.achieved_at) as rk
    from best_scores bs join profiles p on p.id = bs.user_id
    where bs.mode = p_mode and not p.banned and (p_country is null or p.country = p_country)
      and (not p_friends or bs.user_id = auth.uid() or public.fid_are_friends(bs.user_id, auth.uid()))
  )
  select b.rk, b.username, b.avatar::int,
         case when b.show_country or b.user_id = auth.uid() or public.fid_are_friends(b.user_id, auth.uid()) then b.country end,
         b.score, b.user_id is not distinct from auth.uid(), public.fid_are_friends(b.user_id, auth.uid()), b.streak
  from b
  where p_search is null or b.username ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by b.rk
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
$function$;

drop function if exists public.leaderboard_meta(int, text);
create or replace function public.leaderboard_meta(p_mode integer, p_country text default null, p_friends boolean default false)
returns json language sql stable security definer set search_path to 'public' as $function$
  with b as (
    select bs.user_id, bs.score, row_number() over (order by bs.score desc, bs.achieved_at) as rk
    from best_scores bs join profiles p on p.id = bs.user_id
    where bs.mode = p_mode and not p.banned and (p_country is null or p.country = p_country)
      and (not p_friends or bs.user_id = auth.uid() or public.fid_are_friends(bs.user_id, auth.uid()))
  )
  select json_build_object(
    'total', (select count(*) from b),
    'me', (select json_build_object('rank', rk, 'score', score) from b where user_id = auth.uid()))
$function$;

-- Film window, now with how often each film has been guessed ----------------

create or replace function public.film_details(p_id bigint) returns json
language sql stable security definer set search_path to 'public' as $function$
  select json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster,
    'overview', f.overview, 'rating', f.rating, 'cert', f.cert, 'runtime', f.runtime,
    'budget', f.budget, 'revenue', f.revenue, 'lang', f.lang, 'genres', f.genres,
    'collection', f.collection, 'released', f.released, 'tagline', f.tagline, 'director', f.director,
    'fact', (select fact from film_facts where film_id = f.id),
    'votes_pct', (select round(100.0 * count(*) filter (where o.votes < f.votes) / greatest(count(*), 1)) from films o),
    'rating_pct', case when f.rating is not null and f.votes >= 200 then (select round(100.0 * count(*) filter (where o.rating < f.rating) / greatest(count(*), 1)) from films o where o.votes >= 200) end,
    'year_rank', (select count(*) + 1 from films o where o.year = f.year and o.votes > f.votes),
    'director_films', case when f.director is not null then (select count(*) from films o where o.director = f.director) end,
    'collection_size', case when f.collection is not null then (select count(*) from films o where o.collection = f.collection) end,
    'collection_pos', case when f.collection is not null then (select count(*) + 1 from films o where o.collection = f.collection and o.released < f.released) end,
    'lang_films', case when f.lang is not null and f.lang <> 'en' then (select count(*) from films o where o.lang = f.lang) end,
    'named', (select count(*) from games g where g.found_ids @> array[f.id]),
    'guessed', (select count(*) from games g where g.found_ids @> array[f.id]) + (select count(*) from room_players rp where rp.found_ids @> array[f.id]),
    'guessed_players', (select count(distinct who) from (
        select coalesce(g.user_id::text, 'g' || g.id::text) who from games g where g.found_ids @> array[f.id]
        union all select coalesce(rp.user_id::text, 'r' || rp.id::text) from room_players rp where rp.found_ids @> array[f.id]) w))
  from films f where f.id = p_id
$function$;

grant execute on function public.room_create(text,int,text,text,int,text), public.room_category_ids(uuid,text),
  public.leaderboard(int,text,int,int,text,boolean), public.leaderboard_meta(int,text,boolean), public.film_details(bigint)
  to anon, authenticated;
