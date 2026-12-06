-- =====================================================================
-- Fidelio database
-- Paste this whole file into the Supabase SQL Editor and press Run.
-- It is safe to run again later: it only adds or replaces things.
-- =====================================================================

create extension if not exists unaccent with schema extensions;
create extension if not exists fuzzystrmatch with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Title matching
-- Every typed answer and every film name is turned into a "key" the same
-- way: lower case, accents and punctuation removed, "Part II" -> "2",
-- "The" at the start dropped, spaces removed.
-- ---------------------------------------------------------------------

create or replace function public.fid_unaccent(t text) returns text
language sql immutable parallel safe strict set search_path = public, extensions
as $$ select extensions.unaccent('extensions.unaccent'::regdictionary, t) $$;

create or replace function public.fid_key(t text) returns text
language plpgsql immutable parallel safe set search_path = public, extensions
as $$
declare s text := lower(public.fid_unaccent(coalesce(t, '')));
begin
  s := replace(s, '&', ' and ');
  s := regexp_replace(s, '[^a-z0-9 ]', ' ', 'g');
  s := regexp_replace(s, '\m(part|pt)\M', ' ', 'g');
  s := regexp_replace(s, '\miii\M', '3', 'g');
  s := regexp_replace(s, '\mii\M', '2', 'g');
  s := regexp_replace(s, '\miv\M', '4', 'g');
  s := regexp_replace(s, '\mtwo\M', '2', 'g');
  s := regexp_replace(s, '\mthree\M', '3', 'g');
  s := regexp_replace(s, '\mfour\M', '4', 'g');
  s := regexp_replace(s, '\mfive\M', '5', 'g');
  s := regexp_replace(s, '\msix\M', '6', 'g');
  s := regexp_replace(s, '\mseven\M', '7', 'g');
  s := regexp_replace(s, '\meight\M', '8', 'g');
  s := regexp_replace(s, '\mnine\M', '9', 'g');
  -- "It Chapter Two" is "It 2", "Kill Bill Vol. 2" is "Kill Bill 2"
  s := regexp_replace(s, '\m(chapter|vol|volume|episode)\s+(?=[0-9])', ' ', 'g');
  s := btrim(regexp_replace(s, '\s+', ' ', 'g'));
  s := regexp_replace(s, '^(the|a|an) ', '');
  return replace(s, ' ', '');
end $$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

create table if not exists public.films (
  id         bigint primary key,            -- TMDB id
  title      text not null,
  year       int,
  votes      int not null default 0,         -- TMDB vote count, used as popularity
  updated_at timestamptz not null default now()
);
alter table public.films add column if not exists poster text;   -- TMDB poster path, like /abc123.jpg

-- Every name a film can be typed as. prio 0 = alias added by an admin,
-- 1 = official title, 2 = other titles and short forms.
create table if not exists public.film_names (
  id      bigserial primary key,
  film_id bigint not null references public.films(id) on delete cascade,
  name    text not null,
  prio    smallint not null default 2,
  source  text not null default 'tmdb' check (source in ('tmdb', 'admin')),
  key     text generated always as (public.fid_key(name)) stored,
  key_len int  generated always as (length(public.fid_key(name))) stored,
  digits  text generated always as (regexp_replace(public.fid_key(name), '\D', '', 'g')) stored,
  unique (film_id, name)
);
create index if not exists film_names_key on public.film_names (key);
create index if not exists film_names_len on public.film_names (key_len, digits);
create index if not exists film_names_key_c on public.film_names ((key collate "C"));

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null,
  avatar       smallint not null default 0 check (avatar between 0 and 5),
  country      text not null default 'United Kingdom' check (length(country) between 2 and 40),
  show_country boolean not null default false,
  is_admin     boolean not null default false,
  banned       boolean not null default false,
  agreed_at    timestamptz,
  created_at   timestamptz not null default now(),
  constraint username_format check (username ~ '^[A-Za-z0-9_]{3,16}$')
);
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

create table if not exists public.games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete cascade,
  mode        smallint not null check (mode in (1, 5, 10, 15, 20)),
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null,
  finished_at timestamptz,
  found_ids   bigint[] not null default '{}',
  guesses     int not null default 0,
  score       int not null default 0
);
create index if not exists games_started on public.games (started_at);

create table if not exists public.best_scores (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  mode        smallint not null,
  score       int not null,
  game_id     uuid,
  achieved_at timestamptz not null default now(),
  primary key (user_id, mode)
);
create index if not exists best_scores_board on public.best_scores (mode, score desc, achieved_at);

create table if not exists public.friend_requests (
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);

create table if not exists public.friendships (
  a          uuid not null references public.profiles(id) on delete cascade,
  b          uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);

create table if not exists public.reports (
  id          bigserial primary key,
  reporter    uuid references public.profiles(id) on delete set null,
  reported    uuid not null references public.profiles(id) on delete cascade,
  reason      text not null check (reason in ('username', 'cheating', 'other')),
  details     text check (length(details) <= 500),
  status      text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);

-- Words that can't be used in usernames. Filled by blocked_terms.sql and the admin page.
create table if not exists public.blocked_terms (
  term     text primary key check (term ~ '^[a-z0-9_]+$'),
  kind     text not null default 'contains' check (kind in ('exact', 'contains')),
  source   text not null default 'admin',
  added_at timestamptz not null default now()
);

-- Lock every table. The site only talks to the database through the
-- functions below, which check who is asking.
alter table public.films           enable row level security;
alter table public.film_names      enable row level security;
alter table public.profiles        enable row level security;
alter table public.games           enable row level security;
alter table public.best_scores     enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships     enable row level security;
alter table public.reports         enable row level security;
alter table public.blocked_terms   enable row level security;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
-- The weekly film sync uses the secret key, which acts as service_role.
grant select, insert, update, delete on public.films, public.film_names to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------
-- Film index for the browser
-- The site downloads this once and keeps it, so typed answers can be
-- recognised instantly. The server still checks and records every answer.
-- ---------------------------------------------------------------------

create materialized view if not exists public.film_keys as
  with best as (
    select distinct on (fn.key) fn.key, f.id, f.title, f.votes
    from film_names fn join films f on f.id = fn.film_id
    where fn.key <> ''
    order by fn.key, fn.prio, f.votes desc
  )
  select b.key, b.id, b.title,
         exists (select 1 from film_names fn2 join films f2 on f2.id = fn2.film_id
                 where fn2.key collate "C" > b.key collate "C"
                   and fn2.key collate "C" < (b.key || '{') collate "C"
                   and fn2.film_id <> b.id and f2.votes >= b.votes / 10) as wait
  from best b;
create unique index if not exists film_keys_key on public.film_keys (key);
revoke all on public.film_keys from anon, authenticated;

create table if not exists public.fid_meta (k text primary key, v text not null);
alter table public.fid_meta enable row level security;
revoke all on public.fid_meta from anon, authenticated;

-- Remove other names that would let a sequel count by a number it doesn't have,
-- like "Thor 2" for Thor: The Dark World, and names that are only a number.
create or replace function public.fid_clean_names() returns int
language plpgsql volatile security definer set search_path = public
as $$
declare n int;
begin
  delete from film_names fn using films f
  where f.id = fn.film_id
    and ((fn.prio > 1
          and (fn.key_len <= 1 or fn.key ~ '^[0-9]*$'
               or (fn.digits <> '' and fn.digits <> regexp_replace(public.fid_key(f.title), '\D', '', 'g'))))
         -- a one character title only counts when the film is well known: M, X and 9
         or (fn.key_len <= 1 and f.votes < 2000));
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.refresh_film_index() returns text
language plpgsql security definer set search_path = public
as $$
declare v text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');
begin
  perform public.fid_clean_names();
  refresh materialized view public.film_keys;
  insert into fid_meta (k, v) values ('film_index', v) on conflict (k) do update set v = excluded.v;
  return v;
end $$;

create or replace function public.film_index_version() returns text
language sql stable security definer set search_path = public
as $$ select coalesce((select v from fid_meta where k = 'film_index'), '0') $$;

create or replace function public.film_index() returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'v', public.film_index_version(),
    'films', (select coalesce(json_agg(json_build_array(id, title)), '[]'::json)
              from (select distinct id, title from film_keys) f),
    'keys', (select coalesce(json_agg(json_build_array(key, id, case when wait then 1 else 0 end)), '[]'::json)
             from film_keys))
$$;

-- Extra details shown when a poster is opened on a profile.
alter table public.films add column if not exists overview text;
alter table public.films add column if not exists rating numeric(3,1);
alter table public.films add column if not exists cert text;
alter table public.films add column if not exists runtime int;
alter table public.films add column if not exists budget bigint;
alter table public.films add column if not exists revenue bigint;
alter table public.films add column if not exists lang text;
alter table public.films add column if not exists genres text[];
alter table public.films add column if not exists collection text;
alter table public.films add column if not exists released date;
alter table public.films add column if not exists tagline text;
alter table public.films add column if not exists director text;
create index if not exists films_director on public.films (director);
create index if not exists films_collection on public.films (collection);

-- Hand picked behind the scenes facts for well known films, shown on the back of the poster card.
create table if not exists public.film_facts (
  film_id bigint primary key references public.films(id) on delete cascade,
  fact text not null
);
alter table public.film_facts enable row level security;
revoke all on public.film_facts from anon, authenticated;

create or replace function public.film_details(p_id bigint) returns json
language sql stable security definer set search_path = public
as $$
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
    'named', (select count(*) from games g where f.id = any (g.found_ids)))
  from films f where f.id = p_id
$$;

-- Poster for one film, shown under the box after a correct answer.
create or replace function public.film_poster(p_id bigint) returns text
language sql stable security definer set search_path = public
as $$ select poster from films where id = p_id $$;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

create or replace function public.fid_name_ok(p text) returns boolean
language sql stable security definer set search_path = public
as $$
  select p ~ '^[A-Za-z0-9_]{3,16}$'
     and not exists (select 1 from blocked_terms b
                     where (b.kind = 'exact' and b.term = lower(p))
                        or (b.kind = 'contains' and strpos(lower(p), b.term) > 0))
$$;

create or replace function public.fid_uid() returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Please sign in first.'; end if;
  if exists (select 1 from profiles where id = u and banned) then
    raise exception 'This account has been suspended.';
  end if;
  return u;
end $$;

create or replace function public.fid_is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from profiles where id = auth.uid() and is_admin and not banned) $$;

create or replace function public.fid_require_admin() returns void
language plpgsql stable security definer set search_path = public
as $$ begin if not public.fid_is_admin() then raise exception 'Admins only.'; end if; end $$;

create or replace function public.fid_user_by_name(p text) returns uuid
language sql stable security definer set search_path = public
as $$ select id from profiles where lower(username) = lower(btrim(p)) $$;

create or replace function public.fid_are_friends(x uuid, y uuid) returns boolean
language sql stable security definer set search_path = public
as $$ select x is not null and y is not null and exists (select 1 from friendships where a = least(x, y) and b = greatest(x, y)) $$;

-- Rank of a player on a board. Ties go to whoever got the score first.
create or replace function public.fid_rank(p_user uuid, p_mode int, p_country text)
returns table (rank bigint, total bigint)
language sql stable security definer set search_path = public
as $$
  with b as (
    select bs.user_id,
           row_number() over (order by bs.score desc, bs.achieved_at) as rk,
           count(*) over () as tot
    from best_scores bs join profiles p on p.id = bs.user_id
    where bs.mode = p_mode and not p.banned and (p_country is null or p.country = p_country)
  )
  select rk, tot from b where user_id = p_user
$$;

-- ---------------------------------------------------------------------
-- New accounts: create the profile from the details given at sign up
-- ---------------------------------------------------------------------

create or replace function public.fid_handle_new_user() returns trigger
language plpgsql security definer set search_path = public
as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
        nm text := btrim(coalesce(m->>'username', ''));
begin
  if coalesce((m->>'age_ok')::boolean, false) is not true then
    raise exception 'You must be 13 or older to create an account.';
  end if;
  if not public.fid_name_ok(nm) then raise exception 'That username is not allowed.'; end if;
  if exists (select 1 from profiles where lower(username) = lower(nm)) then
    raise exception 'That username is taken.';
  end if;
  insert into profiles (id, username, avatar, country, agreed_at)
  values (new.id, nm,
          least(greatest(coalesce((m->>'avatar')::int, 0), 0), 5),
          left(coalesce(nullif(m->>'country', ''), 'United Kingdom'), 40),
          now());
  return new;
end $$;

drop trigger if exists fid_on_auth_user_created on auth.users;
create trigger fid_on_auth_user_created after insert on auth.users
  for each row execute function public.fid_handle_new_user();

create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public
as $$ select public.fid_name_ok(btrim(p_username)) and public.fid_user_by_name(p_username) is null $$;

create or replace function public.my_profile() returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object('username', username, 'avatar', avatar, 'country', country,
           'show_country', show_country, 'is_admin', is_admin, 'banned', banned)
  from profiles where id = auth.uid()
$$;

create or replace function public.update_my_settings(p_avatar int, p_country text, p_show_country boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare u uuid := public.fid_uid();
begin
  update profiles set
    avatar = coalesce(least(greatest(p_avatar, 0), 5), avatar),
    country = coalesce(left(nullif(btrim(p_country), ''), 40), country),
    show_country = coalesce(p_show_country, show_country)
  where id = u;
end $$;

-- ---------------------------------------------------------------------
-- The game. The server keeps the clock and checks every answer,
-- so scores can't be faked from the browser.
-- ---------------------------------------------------------------------

create or replace function public.fid_match(p_guess text)
returns table (film_id bigint, title text, year int)
language plpgsql stable security definer set search_path = public, extensions
as $$
declare k text := public.fid_key(p_guess);
        n int := length(k);
        maxd int;
        dg text;
begin
  if n = 0 then return; end if;
  return query
    select f.id, f.title, f.year from film_names fn join films f on f.id = fn.film_id
    where fn.key = k order by fn.prio, f.votes desc limit 1;
  if found or n < 5 then return; end if;
  maxd := case when n < 9 then 1 else 2 end;
  dg := regexp_replace(k, '\D', '', 'g');
  return query
    select f.id, f.title, f.year from film_names fn join films f on f.id = fn.film_id
    where fn.key_len between n - maxd and n + maxd
      and fn.digits = dg
      and extensions.levenshtein_less_equal(fn.key, k, maxd) <= maxd
    order by extensions.levenshtein_less_equal(fn.key, k, maxd), fn.prio, f.votes desc
    limit 1;
end $$;

create or replace function public.start_game(p_mode int) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := auth.uid(); g games;
begin
  if p_mode not in (1, 5, 10, 15) then raise exception 'Unknown round length.'; end if;
  if u is not null and exists (select 1 from profiles where id = u and banned) then
    raise exception 'This account has been suspended.';
  end if;
  delete from games where user_id is null and started_at < now() - interval '2 days';
  insert into games (user_id, mode, ends_at)
  values (u, p_mode, now() + make_interval(mins => p_mode))
  returning * into g;
  return json_build_object('id', g.id, 'ends_at', g.ends_at, 'server_now', now(), 'films', (select count(*) from films));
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
    return json_build_object('status', 'dup', 'title', m.title, 'year', m.year, 'count', g.score);
  end if;
  update games set found_ids = found_ids || m.film_id, score = score + 1 where id = g.id;
  return json_build_object('status', 'ok', 'title', m.title, 'year', m.year, 'count', g.score + 1);
end $$;

-- Checks an answer while the player is still typing. Only exact matches count,
-- so half typed titles never score. If a longer title also starts with what
-- they've typed, like "Alien" and "Aliens", it waits for them to pause first.
drop function if exists public.auto_guess(uuid, text, boolean);
-- Rejected answers that the browser thought were right, kept so mismatches can be looked into.
create table if not exists public.guess_misses (
  id bigserial primary key, at timestamptz not null default now(), game uuid, guess text, film bigint, status text, server_film bigint
);
alter table public.guess_misses enable row level security;
revoke all on public.guess_misses from anon, authenticated;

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
  if m.film_id = any (g.found_ids) then
    if p_film is not null and p_film <> m.film_id then insert into guess_misses (game, guess, film, status, server_film) values (g.id, p_guess, p_film, 'dup', m.film_id); end if;
    return json_build_object('status', 'dup', 'title', m.title, 'year', m.year, 'count', g.score);
  end if;
  update games set found_ids = found_ids || m.film_id, score = score + 1, guesses = guesses + 1 where id = g.id;
  return json_build_object('status', 'ok', 'title', m.title, 'year', m.year, 'count', g.score + 1);
end $$;

create or replace function public.fid_save_best(p_user uuid, g games) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if g.score <= 0 then return; end if;
  insert into best_scores (user_id, mode, score, game_id, achieved_at)
  values (p_user, g.mode, g.score, g.id, coalesce(g.finished_at, now()))
  on conflict (user_id, mode) do update
    set score = excluded.score, game_id = excluded.game_id, achieved_at = excluded.achieved_at
    where excluded.score > best_scores.score;
end $$;

create or replace function public.finish_game(p_game uuid) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare g games; rk bigint; tot bigint; best int; prev int; isnew boolean := false;
begin
  select * into g from games where id = p_game for update;
  if not found then raise exception 'Game not found.'; end if;
  if g.user_id is not null and g.user_id is distinct from auth.uid() then raise exception 'Not your game.'; end if;
  if g.finished_at is null then
    update games set finished_at = least(now(), ends_at) where id = g.id returning * into g;
  end if;
  if g.user_id is not null and not exists (select 1 from profiles where id = g.user_id and banned) then
    select score into prev from best_scores where user_id = g.user_id and mode = g.mode and game_id is distinct from g.id;
    perform public.fid_save_best(g.user_id, g);
    select score, game_id = g.id into best, isnew from best_scores where user_id = g.user_id and mode = g.mode;
    select x.rank, x.total into rk, tot from public.fid_rank(g.user_id, g.mode, null) x;
  end if;
  return json_build_object('score', g.score, 'mode', g.mode, 'saved', g.user_id is not null,
    'films', (select coalesce(json_agg(f.title order by x.ord), '[]'::json)
              from unnest(g.found_ids) with ordinality x(fid, ord) join films f on f.id = x.fid),
    'best', best, 'rank', rk, 'total', tot,
    -- a new personal best that beats an earlier one, so the site can celebrate
    'new_best', coalesce(isnew, false) and prev is not null, 'prev_best', prev);
end $$;

-- After signing up, a guest can put the game they just played on the board.
create or replace function public.claim_game(p_game uuid) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); g games;
begin
  select * into g from games where id = p_game for update;
  if not found or g.user_id is not null or g.started_at < now() - interval '24 hours' then
    return json_build_object('claimed', false);
  end if;
  update games set user_id = u, finished_at = coalesce(finished_at, least(now(), ends_at))
  where id = g.id returning * into g;
  perform public.fid_save_best(u, g);
  return json_build_object('claimed', true, 'score', g.score, 'mode', g.mode);
end $$;

-- ---------------------------------------------------------------------
-- Leaderboards
-- ---------------------------------------------------------------------

create or replace function public.leaderboard(p_mode int, p_country text default null, p_offset int default 0, p_limit int default 50, p_search text default null)
returns table (rank bigint, username text, avatar int, country text, score int, is_me boolean, is_friend boolean)
language sql stable security definer set search_path = public
as $$
  with b as (
    select bs.user_id, bs.score, p.username, p.avatar, p.country, p.show_country,
           row_number() over (order by bs.score desc, bs.achieved_at) as rk
    from best_scores bs join profiles p on p.id = bs.user_id
    where bs.mode = p_mode and not p.banned and (p_country is null or p.country = p_country)
  )
  select b.rk, b.username, b.avatar::int,
         case when b.show_country or b.user_id = auth.uid() or public.fid_are_friends(b.user_id, auth.uid()) then b.country end,
         b.score, b.user_id is not distinct from auth.uid(), public.fid_are_friends(b.user_id, auth.uid())
  from b
  where p_search is null or b.username ilike '%' || replace(replace(replace(p_search, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  order by b.rk
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
$$;

create or replace function public.leaderboard_meta(p_mode int, p_country text default null) returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'total', (select count(*) from best_scores bs join profiles p on p.id = bs.user_id
              where bs.mode = p_mode and not p.banned and (p_country is null or p.country = p_country)),
    'me', (select json_build_object('rank', r.rank, 'score', bs.score)
           from best_scores bs, public.fid_rank(auth.uid(), p_mode, p_country) r
           where bs.user_id = auth.uid() and bs.mode = p_mode))
$$;

-- ---------------------------------------------------------------------
-- Profiles and friends
-- ---------------------------------------------------------------------

create or replace function public.get_profile(p_username text) returns json
language plpgsql stable security definer set search_path = public
as $$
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
    'stats', stats);
end $$;

-- Every film a player has ever named, for the films section of their profile.
-- Only the player and their friends can see it.
drop function if exists public.profile_films(text, text, int, int);
create or replace function public.profile_films(p_username text, p_sort text default 'recent', p_offset int default 0, p_limit int default 60, p_search text default null)
returns json language plpgsql stable security definer set search_path = public
as $$
declare me uuid := auth.uid(); p profiles;
begin
  select * into p from profiles where lower(username) = lower(btrim(p_username));
  if not found then raise exception 'Player not found.'; end if;
  if p.id is distinct from me and not public.fid_are_friends(p.id, me) then
    raise exception 'Become friends to see their films.';
  end if;
  return (
    with f as (
      select x.fid, count(*) as times,
             min(coalesce(g.finished_at, g.started_at)) as first_at,
             max(coalesce(g.finished_at, g.started_at)) as last_at
      from games g cross join unnest(g.found_ids) x(fid)
      where g.user_id = p.id
      group by x.fid
    )
    , fs as (
      select f.* from f join films fl on fl.id = f.fid
      where coalesce(btrim(p_search), '') = ''
         or fl.title ilike '%' || btrim(p_search) || '%'
         or public.fid_key(fl.title) like '%' || public.fid_key(p_search) || '%'
    )
    select json_build_object(
      'total', (select count(*) from f),
      'matches', (select count(*) from fs),
      'all_films', (select count(*) from films),
      'films', (select coalesce(json_agg(s order by s.rn), '[]'::json) from (
        select fl.id, fl.title, fl.year, fl.poster, f.times, f.first_at as first,
               row_number() over (order by
                 case when p_sort = 'az' then lower(fl.title) end,
                 case when p_sort = 'most' then f.times end desc,
                 case when p_sort = 'old' then f.first_at end,
                 case when p_sort = 'year_asc' then fl.year end asc nulls last,
                 case when p_sort = 'year_desc' then fl.year end desc nulls last,
                 f.last_at desc, fl.id) as rn
        from fs f join films fl on fl.id = f.fid
        order by rn
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 120)) s))
  );
end $$;

create or replace function public.send_friend_request(p_username text) returns text
language plpgsql volatile security definer set search_path = public
as $$
declare me uuid := public.fid_uid(); them uuid := public.fid_user_by_name(p_username);
begin
  if them is null or exists (select 1 from profiles where id = them and banned) then
    raise exception 'No player has that username.';
  end if;
  if them = me then raise exception 'That''s you.'; end if;
  if public.fid_are_friends(me, them) then raise exception 'You''re already friends.'; end if;
  if exists (select 1 from friend_requests where from_id = them and to_id = me) then
    delete from friend_requests where from_id = them and to_id = me;
    insert into friendships (a, b) values (least(me, them), greatest(me, them)) on conflict do nothing;
    return 'accepted';
  end if;
  if exists (select 1 from friend_requests where from_id = me and to_id = them) then
    raise exception 'You''ve already sent them a request.';
  end if;
  if (select count(*) from friend_requests where from_id = me) >= 100 then
    raise exception 'You have too many requests waiting.';
  end if;
  insert into friend_requests (from_id, to_id) values (me, them);
  return 'sent';
end $$;

create or replace function public.respond_friend_request(p_username text, p_accept boolean) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare me uuid := public.fid_uid(); them uuid := public.fid_user_by_name(p_username);
begin
  delete from friend_requests where from_id = them and to_id = me;
  if not found then raise exception 'That request no longer exists.'; end if;
  if p_accept then
    insert into friendships (a, b) values (least(me, them), greatest(me, them)) on conflict do nothing;
  end if;
end $$;

create or replace function public.cancel_friend_request(p_username text) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare me uuid := public.fid_uid();
begin delete from friend_requests where from_id = me and to_id = public.fid_user_by_name(p_username); end $$;

create or replace function public.remove_friend(p_username text) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare me uuid := public.fid_uid(); them uuid := public.fid_user_by_name(p_username);
begin delete from friendships where a = least(me, them) and b = greatest(me, them); end $$;

create or replace function public.my_friends() returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'friends', coalesce((select json_agg(json_build_object('username', p.username, 'avatar', p.avatar, 'country', p.country) order by lower(p.username))
                from friendships f join profiles p on p.id = case when f.a = auth.uid() then f.b else f.a end
                where (f.a = auth.uid() or f.b = auth.uid()) and not p.banned), '[]'::json),
    'incoming', coalesce((select json_agg(json_build_object('username', p.username, 'avatar', p.avatar,
                  'country', case when p.show_country then p.country end) order by r.created_at desc)
                from friend_requests r join profiles p on p.id = r.from_id
                where r.to_id = auth.uid() and not p.banned), '[]'::json),
    'outgoing', coalesce((select json_agg(json_build_object('username', p.username, 'avatar', p.avatar,
                  'country', case when p.show_country then p.country end) order by r.created_at desc)
                from friend_requests r join profiles p on p.id = r.to_id
                where r.from_id = auth.uid()), '[]'::json))
$$;

create or replace function public.report_player(p_username text, p_reason text, p_details text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare me uuid := public.fid_uid(); them uuid := public.fid_user_by_name(p_username);
begin
  if them is null then raise exception 'Player not found.'; end if;
  if (select count(*) from reports where reporter = me and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Please try again tomorrow.';
  end if;
  insert into reports (reporter, reported, reason, details) values (me, them, p_reason, left(p_details, 500));
end $$;

-- ---------------------------------------------------------------------
-- Your data
-- ---------------------------------------------------------------------

create or replace function public.export_my_data() returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'account', (select json_build_object('email', u.email, 'username', p.username, 'avatar', p.avatar,
                  'country', p.country, 'show_country', p.show_country, 'agreed_to_terms', p.agreed_at,
                  'created_at', p.created_at)
                from profiles p join auth.users u on u.id = p.id where p.id = auth.uid()),
    'best_scores', (select coalesce(json_agg(json_build_object('mode', mode, 'score', score, 'achieved_at', achieved_at)), '[]'::json)
                    from best_scores where user_id = auth.uid()),
    'games', (select coalesce(json_agg(json_build_object('mode', g.mode, 'score', g.score, 'started_at', g.started_at,
                'films', (select coalesce(json_agg(f.title), '[]'::json) from films f where f.id = any (g.found_ids)))
                order by g.started_at desc), '[]'::json)
              from games g where g.user_id = auth.uid()),
    'friends_and_requests', public.my_friends(),
    'reports_sent', (select coalesce(json_agg(json_build_object('player', p.username, 'reason', r.reason, 'created_at', r.created_at)), '[]'::json)
                     from reports r join profiles p on p.id = r.reported where r.reporter = auth.uid()))
$$;

create or replace function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Please sign in first.'; end if;
  delete from auth.users where id = u;   -- removes profile, scores, games, friends
end $$;

-- ---------------------------------------------------------------------
-- Admin
-- To make yourself an admin, run once in the SQL Editor:
--   update public.profiles set is_admin = true where username = 'YourUsername';
-- ---------------------------------------------------------------------

create or replace function public.admin_stats() returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return json_build_object(
    'players', (select count(*) from profiles),
    'new_players_7d', (select count(*) from profiles where created_at > now() - interval '7 days'),
    'games_today', (select count(*) from games where started_at > date_trunc('day', now())),
    'games_7d', (select count(*) from games where started_at > now() - interval '7 days'),
    'open_reports', (select count(*) from reports where status = 'open'),
    'banned', (select count(*) from profiles where banned),
    'films', (select count(*) from films),
    'film_names', (select count(*) from film_names));
end $$;

create or replace function public.admin_reports(p_status text default 'open') returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return (select coalesce(json_agg(json_build_object('id', r.id, 'reporter', rp.username, 'reported', tp.username,
            'reported_banned', tp.banned, 'reason', r.reason, 'details', r.details, 'status', r.status,
            'created_at', r.created_at,
            'reports_against', (select count(*) from reports x where x.reported = r.reported))
            order by r.created_at desc), '[]'::json)
          from (select * from reports where p_status is null or status = p_status order by created_at desc limit 200) r
          left join profiles rp on rp.id = r.reporter
          join profiles tp on tp.id = r.reported);
end $$;

create or replace function public.admin_set_report(p_id bigint, p_status text) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  update reports set status = p_status, resolved_at = case when p_status = 'open' then null else now() end where id = p_id;
end $$;

drop function if exists public.admin_find_players(text);
create or replace function public.admin_find_players(p_query text default '', p_filter text default null, p_offset int default 0) returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return json_build_object(
    'total', (select count(*) from profiles p join auth.users u on u.id = p.id
              where (coalesce(p_query, '') = '' or p.username ilike '%' || p_query || '%' or u.email ilike '%' || p_query || '%')
                and (p_filter is null or (p_filter = 'new' and p.created_at > now() - interval '7 days') or (p_filter = 'banned' and p.banned))),
    'players', (select coalesce(json_agg(x), '[]'::json) from (
      select p.username, u.email, p.country, p.banned, p.is_admin, p.created_at,
             (select json_object_agg(mode, score) from best_scores where user_id = p.id) as best,
             (select count(*) from reports where reported = p.id) as reports,
             (select count(*) from games where user_id = p.id) as games
      from profiles p join auth.users u on u.id = p.id
      where (coalesce(p_query, '') = '' or p.username ilike '%' || p_query || '%' or u.email ilike '%' || p_query || '%')
        and (p_filter is null or (p_filter = 'new' and p.created_at > now() - interval '7 days') or (p_filter = 'banned' and p.banned))
      order by case when p_filter = 'new' or coalesce(p_query, '') = '' then p.created_at end desc nulls last, lower(p.username)
      offset greatest(p_offset, 0) limit 100) x));
end $$;

create or replace function public.admin_set_ban(p_username text, p_banned boolean) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  update profiles set banned = p_banned where lower(username) = lower(p_username) and not is_admin;
  if not found then raise exception 'Player not found, or they are an admin.'; end if;
end $$;

create or replace function public.admin_rename(p_username text, p_new text) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  if p_new !~ '^[A-Za-z0-9_]{3,16}$' then raise exception 'Usernames need 3 to 16 letters, numbers or underscores.'; end if;
  if exists (select 1 from profiles where lower(username) = lower(p_new) and lower(username) <> lower(p_username)) then
    raise exception 'That username is taken.';
  end if;
  update profiles set username = p_new where lower(username) = lower(p_username);
  if not found then raise exception 'Player not found.'; end if;
end $$;

create or replace function public.admin_delete_scores(p_username text, p_mode int default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  delete from best_scores where user_id = public.fid_user_by_name(p_username) and (p_mode is null or mode = p_mode);
end $$;

create or replace function public.admin_reset_board(p_mode int) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  delete from best_scores where mode = p_mode;
end $$;

create or replace function public.admin_search_films(p_query text) returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return (select coalesce(json_agg(x), '[]'::json) from (
    select f.id, f.title, f.year, f.votes,
           (select json_agg(json_build_object('name', n.name, 'source', n.source) order by n.prio, n.name)
            from film_names n where n.film_id = f.id) as names
    from films f
    where f.title ilike '%' || p_query || '%' or f.id::text = p_query
    order by f.votes desc limit 30) x);
end $$;

create or replace function public.admin_add_alias(p_film bigint, p_alias text) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  if length(public.fid_key(p_alias)) = 0 then raise exception 'That alias is empty.'; end if;
  insert into film_names (film_id, name, prio, source) values (p_film, btrim(p_alias), 0, 'admin')
  on conflict (film_id, name) do update set prio = 0, source = 'admin';
  perform public.refresh_film_index();
end $$;

create or replace function public.admin_remove_alias(p_film bigint, p_alias text) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  delete from film_names where film_id = p_film and name = p_alias and source = 'admin';
  perform public.refresh_film_index();
end $$;

create or replace function public.admin_check_username(p_username text) returns json
language plpgsql stable security definer set search_path = public
as $$
declare n text := lower(btrim(p_username));
begin
  perform public.fid_require_admin();
  return json_build_object(
    'allowed', public.fid_name_ok(btrim(p_username)),
    'format_ok', btrim(p_username) ~ '^[A-Za-z0-9_]{3,16}$',
    'taken', public.fid_user_by_name(p_username) is not null,
    'matches', (select coalesce(json_agg(json_build_object('term', term, 'kind', kind) order by term), '[]'::json)
                from blocked_terms where (kind = 'exact' and term = n) or (kind = 'contains' and strpos(n, term) > 0)));
end $$;

create or replace function public.admin_blocked_terms(p_query text default null) returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return json_build_object(
    'total', (select count(*) from blocked_terms),
    'terms', (select coalesce(json_agg(json_build_object('term', term, 'kind', kind, 'source', source) order by term), '[]'::json)
              from (select * from blocked_terms
                    where p_query is null or p_query = '' or term like '%' || lower(p_query) || '%'
                    order by term limit 300) t));
end $$;

create or replace function public.admin_set_blocked_term(p_term text, p_kind text) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare t text := lower(btrim(p_term));
begin
  perform public.fid_require_admin();
  if t !~ '^[a-z0-9_]+$' then raise exception 'Words can only use letters, numbers and underscores.'; end if;
  if p_kind not in ('exact', 'contains') then raise exception 'Choose exact or contains.'; end if;
  insert into blocked_terms (term, kind, source) values (t, p_kind, 'admin')
  on conflict (term) do update set kind = excluded.kind;
end $$;

create or replace function public.admin_remove_blocked_term(p_term text) returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  delete from blocked_terms where term = lower(btrim(p_term));
end $$;

create or replace function public.admin_test_guess(p_guess text) returns json
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.fid_require_admin();
  return (select json_build_object('key', public.fid_key(p_guess), 'film_id', m.film_id, 'title', m.title, 'year', m.year)
          from (select 1) one left join public.fid_match(p_guess) m on true);
end $$;

-- ---------------------------------------------------------------------
-- Who can call what
-- ---------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.fid_key(text), public.fid_unaccent(text) to anon, authenticated, service_role;
grant execute on function public.refresh_film_index() to service_role;
grant execute on function
  public.username_available(text),
  public.start_game(int),
  public.submit_guess(uuid, text),
  public.auto_guess(uuid, text, boolean, bigint),
  public.film_index_version(),
  public.film_index(),
  public.finish_game(uuid),
  public.leaderboard(int, text, int, int, text),
  public.leaderboard_meta(int, text),
  public.get_profile(text),
  public.profile_films(text, text, int, int, text)
to anon, authenticated;

grant execute on function
  public.my_profile(),
  public.update_my_settings(int, text, boolean),
  public.claim_game(uuid),
  public.send_friend_request(text),
  public.respond_friend_request(text, boolean),
  public.cancel_friend_request(text),
  public.remove_friend(text),
  public.my_friends(),
  public.report_player(text, text, text),
  public.export_my_data(),
  public.delete_my_account(),
  public.admin_stats(),
  public.admin_reports(text),
  public.admin_set_report(bigint, text),
  public.admin_find_players(text, text, int),
  public.admin_set_ban(text, boolean),
  public.admin_rename(text, text),
  public.admin_delete_scores(text, int),
  public.admin_reset_board(int),
  public.admin_search_films(text),
  public.admin_add_alias(bigint, text),
  public.admin_remove_alias(bigint, text),
  public.admin_test_guess(text),
  public.admin_check_username(text),
  public.admin_blocked_terms(text),
  public.admin_set_blocked_term(text, text),
  public.admin_remove_blocked_term(text)
to authenticated;
