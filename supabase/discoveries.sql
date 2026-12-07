-- First discoveries: who named each film first, across solo games and rooms.
-- The first guess of a film claims it, as it happens.
create table if not exists public.first_finds (
  film_id bigint primary key references public.films(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  game_id uuid references public.games(id) on delete set null,
  room_id uuid,
  found_at timestamptz not null default now()
);
create index if not exists first_finds_user on public.first_finds (user_id, found_at desc);
create index if not exists first_finds_game on public.first_finds (game_id);
alter table public.first_finds enable row level security;
revoke all on public.first_finds from anon, authenticated;

create or replace function public.fid_claim_game_finds() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into first_finds (film_id, user_id, game_id)
  select x, new.user_id, new.id from unnest(new.found_ids) x
  where x not in (select unnest(coalesce(old.found_ids, '{}')))
  on conflict (film_id) do nothing;
  return new;
end $$;
drop trigger if exists games_first_finds on public.games;
create trigger games_first_finds after insert or update of found_ids on public.games
  for each row execute function public.fid_claim_game_finds();

create or replace function public.fid_claim_room_finds() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into first_finds (film_id, user_id, room_id)
  select x, new.user_id, new.room from unnest(new.found_ids) x
  where x not in (select unnest(coalesce(old.found_ids, '{}')))
  on conflict (film_id) do nothing;
  return new;
end $$;
drop trigger if exists room_players_first_finds on public.room_players;
create trigger room_players_first_finds after insert or update of found_ids on public.room_players
  for each row execute function public.fid_claim_room_finds();

-- Fill in everything named so far, earliest game or room first.
insert into first_finds (film_id, user_id, game_id, room_id, found_at)
select distinct on (film) film, uid, gid, rid, at from (
  select x film, g.user_id uid, g.id gid, null::uuid rid, g.started_at at from games g, unnest(g.found_ids) x
  union all
  select x, rp.user_id, null, rp.room, r.started_at from room_players rp join rooms r on r.id = rp.room, unnest(rp.found_ids) x where r.started_at is not null
) s where film in (select id from films)
order by film, at
on conflict (film_id) do nothing;

-- The end of game card: films this game discovered.
create or replace function public.game_first_finds(p_game uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare g games;
begin
  select * into g from games where id = p_game;
  if g.id is null or (g.user_id is not null and g.user_id is distinct from auth.uid()) then return '[]'::json; end if;
  return (select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title, 'year', f.year)), '[]'::json)
          from first_finds ff join films f on f.id = ff.film_id where ff.game_id = g.id);
end $$;

-- Every film a player discovered, newest first. Anyone can see these, like streaks.
create or replace function public.profile_discoveries(p_username text) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster) order by ff.found_at desc), '[]'::json)
  from profiles p join first_finds ff on ff.user_id = p.id join films f on f.id = ff.film_id
  where lower(p.username) = lower(btrim(p_username)) and not p.banned
$$;
grant execute on function public.profile_discoveries(text) to anon, authenticated;
revoke execute on function public.fid_claim_game_finds(), public.fid_claim_room_finds() from public, anon, authenticated;

create or replace function public.get_profile(p_username text)
 returns json language plpgsql stable security definer set search_path to 'public'
as $function$
declare me uuid := auth.uid(); p profiles; fr boolean; mine boolean; stats json; nfilms bigint;
begin
  select * into p from profiles where lower(username) = lower(btrim(p_username));
  if not found or (p.banned and p.id is distinct from me and not public.fid_is_admin()) then
    raise exception 'Player not found.';
  end if;
  mine := p.id = me;
  fr := public.fid_are_friends(p.id, me);
  if mine or fr then
    select json_agg(json_build_object('mode', m, 'score', bs.score,
             'rank', (select rank from public.fid_rank(p.id, m, null)),
             'total', (select total from public.fid_rank(p.id, m, null)),
             'country_rank', (select rank from public.fid_rank(p.id, m, p.country))) order by m)
      into stats
    from unnest(array[1, 5, 10, 15]) m left join best_scores bs on bs.user_id = p.id and bs.mode = m;
    select count(distinct x) into nfilms from games g, unnest(g.found_ids) x where g.user_id = p.id;
  end if;
  return json_build_object('username', p.username, 'avatar', p.avatar,
    'country', case when p.show_country or mine or fr then p.country end,
    'is_me', coalesce(mine, false), 'is_friend', fr,
    'request_sent', exists (select 1 from friend_requests where from_id = me and to_id = p.id),
    'request_received', exists (select 1 from friend_requests where from_id = p.id and to_id = me),
    'show_country', case when mine then p.show_country end,
    'films_found', nfilms,
    'streak', public.fid_streak(p), 'best_streak', p.best_streak,
    -- everyone can see how many films a player discovered first
    'discovered', (select count(*) from first_finds where user_id = p.id),
    'stats', stats);
end $function$;

drop function if exists public.leaderboard(int, text, int, int, text, boolean);
create or replace function public.leaderboard(p_mode integer, p_country text default null, p_offset integer default 0, p_limit integer default 50, p_search text default null, p_friends boolean default false)
returns table(rank bigint, username text, avatar integer, country text, score integer, is_me boolean, is_friend boolean, streak integer, discoverer boolean)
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
         b.score, b.user_id is not distinct from auth.uid(), public.fid_are_friends(b.user_id, auth.uid()), b.streak,
         exists (select 1 from first_finds ff where ff.user_id = b.user_id)
  from b
  where p_search is null or b.username ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by b.rk
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
$function$;
grant execute on function public.leaderboard(int,text,int,int,text,boolean) to anon, authenticated;
