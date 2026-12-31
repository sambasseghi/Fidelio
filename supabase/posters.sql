-- Players can pick a different poster for a film. It shows in their favourites and films guessed, never on cards.
-- The choices come from the weekly TMDB sync: the best rated posters in English or with no words.
create table if not exists public.film_posters (
  film_id bigint primary key references public.films(id) on delete cascade,
  posters text[] not null
);
create table if not exists public.poster_picks (
  user_id uuid not null references auth.users(id) on delete cascade,
  film_id bigint not null references public.films(id) on delete cascade,
  poster text not null,
  primary key (user_id, film_id)
);
alter table public.film_posters enable row level security;
alter table public.poster_picks enable row level security;
revoke all on public.film_posters, public.poster_picks from anon, authenticated;
grant select, insert, update on public.film_posters to service_role;

create or replace function public.poster_options(p_film bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('original', f.poster, 'pick', (select poster from poster_picks where user_id = auth.uid() and film_id = p_film),
    'posters', (select coalesce(json_agg(x), '[]'::json) from (select f.poster x where f.poster is not null union all select y from film_posters p, unnest(p.posters) with ordinality u(y, i) where p.film_id = p_film and y is distinct from f.poster) z))
  from films f where f.id = p_film and auth.uid() is not null
$$;
-- Null, or the original, goes back to the normal poster
create or replace function public.set_poster(p_film bigint, p_poster text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); o text;
begin
  select poster into o from films where id = p_film;
  if not found then raise exception 'That film isn''t in the game.'; end if;
  if p_poster is null or p_poster = o then delete from poster_picks where user_id = u and film_id = p_film; return; end if;
  if not exists (select 1 from film_posters where film_id = p_film and p_poster = any (posters)) then raise exception 'That poster isn''t available any more. Pick another.'; end if;
  insert into poster_picks (user_id, film_id, poster) values (u, p_film, p_poster) on conflict (user_id, film_id) do update set poster = excluded.poster;
end $$;
revoke execute on function public.poster_options(bigint), public.set_poster(bigint, text) from public, anon;
grant execute on function public.poster_options(bigint), public.set_poster(bigint, text) to authenticated;

-- A player's favourites with their own posters. orig is the normal one, in case a picked one ever disappears.
create or replace function public.fid_favs_of(p_user uuid) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', coalesce(k.poster, f.poster), 'orig', f.poster) order by i), '[]'::json)
  from profiles p, unnest(p.fav_films) with ordinality x(id, i) join films f on f.id = x.id left join poster_picks k on k.user_id = p_user and k.film_id = f.id where p.id = p_user
$$;
revoke execute on function public.fid_favs_of(uuid) from public, anon, authenticated;
do $$ declare d text;
begin
  d := pg_get_functiondef('public.get_profile(text)'::regprocedure);
  if d !~ 'fid_favs_of' then execute replace(d, 'public.fid_favs(p.fav_films)', 'public.fid_favs_of(p.id)'); end if;
  d := pg_get_functiondef('public.set_favourite(bigint,boolean)'::regprocedure);
  if d !~ 'fid_favs_of' then execute replace(d, 'return public.fid_favs(l);', 'return public.fid_favs_of(u);'); end if;
  d := pg_get_functiondef('public.profile_films(text,text,integer,integer,text)'::regprocedure);
  if d !~ 'poster_picks' then execute replace(d, 'fl.poster, f.times', 'coalesce((select k.poster from poster_picks k where k.user_id = p.id and k.film_id = fl.id), fl.poster) as poster, fl.poster as orig, f.times'); end if;
  d := pg_get_functiondef('public.export_my_data()'::regprocedure);
  if d !~ 'poster_choices' then execute replace(d, '''friends_and_requests'',', '''poster_choices'', (select coalesce(json_agg(json_build_object(''film'', f.title, ''poster'', k.poster)), ''[]''::json) from poster_picks k join films f on f.id = k.film_id where k.user_id = auth.uid()),
    ''friends_and_requests'','); end if;
end $$;
