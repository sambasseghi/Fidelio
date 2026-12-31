-- Up to three favourite films on a player's profile, for everyone to see. Nothing to do with the card game.
alter table public.profiles add column if not exists fav_films bigint[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_fav_films') then alter table public.profiles add constraint profiles_fav_films check (cardinality(fav_films) <= 3); end if;
end $$;

create or replace function public.fid_favs(p_ids bigint[]) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster) order by i), '[]'::json)
  from unnest(p_ids) with ordinality x(id, i) join films f on f.id = x.id
$$;
revoke execute on function public.fid_favs(bigint[]) from public, anon, authenticated;

create or replace function public.set_favourite(p_film bigint, p_on boolean) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l bigint[];
begin
  select fav_films into l from profiles where id = u for update;
  if not p_on then l := array_remove(l, p_film);
  elsif not p_film = any (l) then
    if not exists (select 1 from films where id = p_film) then raise exception 'That film isn''t in the game.'; end if;
    select coalesce(array_agg(x order by i), '{}') into l from unnest(l) with ordinality y(x, i) where exists (select 1 from films where id = x); -- a film that's since been removed frees its slot
    if cardinality(l) >= 3 then raise exception 'You already have 3 favourites. Take one off first.'; end if;
    l := l || p_film;
  end if;
  update profiles set fav_films = l where id = u;
  return public.fid_favs(l);
end $$;

-- Films by title, or any other name they go by. An exact match first, then titles that start that way, then the best known.
create extension if not exists pg_trgm with schema extensions;
create index if not exists films_title_trgm on public.films using gin (lower(title) extensions.gin_trgm_ops);
create index if not exists film_names_trgm on public.film_names using gin (lower(name) extensions.gin_trgm_ops);
create or replace function public.find_films(p_q text) returns json
language plpgsql stable security definer set search_path = public as $$
declare s text := lower(btrim(p_q)); l text; r json;
begin
  if auth.uid() is null or coalesce(char_length(s), 0) not between 1 and 80 then return '[]'::json; end if;
  l := replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_');
  -- one or two letters: only how titles start, as nearly every title has them somewhere
  with ids as (select id from films where lower(title) like case when char_length(s) < 3 then '' else '%' end || l || '%' union select film_id from film_names where lower(name) like l || '%'),
  hit as (
    select f.id, f.title, f.year, f.poster, f.votes,
      case when lower(f.title) in (s, 'the ' || s) or exists (select 1 from film_names n where n.film_id = f.id and lower(n.name) = s) then 2
        when lower(f.title) like l || '%' or lower(f.title) like 'the ' || l || '%' then 1 else 0 end k
    from ids join films f using (id) order by k desc, f.votes desc nulls last, f.id limit 12)
  select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster) order by k desc, votes desc nulls last, id), '[]'::json) into r from hit;
  return r;
end $$;
revoke execute on function public.set_favourite(bigint, boolean), public.find_films(text) from public, anon;
grant execute on function public.set_favourite(bigint, boolean), public.find_films(text) to authenticated;

do $$ declare d text := pg_get_functiondef('public.get_profile(text)'::regprocedure);
begin
  if d !~ 'fid_favs' then execute replace(d, '''films_found'', nfilms,', '''favs'', public.fid_favs(p.fav_films), ''films_found'', nfilms,'); end if;
end $$;

-- "Copy my data" covers favourites, cards and offers too
do $$ declare d text := pg_get_functiondef('public.export_my_data()'::regprocedure);
begin
  if d !~ 'favourite_films' then
    execute replace(d, '''friends_and_requests'',', '''favourite_films'', (select public.fid_favs(p.fav_films) from profiles p where p.id = auth.uid()),
    ''coins'', (select w.coins from wallets w where w.user_id = auth.uid()),
    ''film_cards'', (select coalesce(json_agg(json_build_object(''film'', f.title, ''year'', f.year, ''copies'', c.copies, ''owner_numbers'', c.owners)), ''[]''::json) from film_cards c join films f on f.id = c.film_id where c.user_id = auth.uid()),
    ''offers_sent'', (select coalesce(json_agg(json_build_object(''to'', p.username, ''message'', o.note, ''coins'', o.give_coins, ''status'', o.status, ''created_at'', o.created_at)), ''[]''::json) from card_offers o join profiles p on p.id = o.to_id where o.from_id = auth.uid()),
    ''blocked_players'', (select coalesce(json_agg(p.username), ''[]''::json) from player_blocks b join profiles p on p.id = b.other where b.user_id = auth.uid()),
    ''friends_and_requests'',');
  end if;
end $$;
