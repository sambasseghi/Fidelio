-- Who discovered each film, for the poster wall and the film card.
create or replace function public.fid_discoverer(p_film bigint) returns text
language sql stable security definer set search_path = public as $$
  select p.username from first_finds ff join profiles p on p.id = ff.user_id where ff.film_id = p_film and not p.banned
$$;
revoke execute on function public.fid_discoverer(bigint) from public, anon, authenticated;
create or replace function public.profile_films(p_username text, p_sort text default 'recent', p_offset integer default 0, p_limit integer default 60, p_search text default null)
 returns json language plpgsql stable security definer set search_path to 'public'
as $function$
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
               -- the player who named it first, unless that's whoever owns this wall
               (select dp.username from first_finds ff join profiles dp on dp.id = ff.user_id
                 where ff.film_id = fl.id and ff.user_id <> p.id and not dp.banned) as by,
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
end $function$;
create or replace function public.film_details(p_id bigint)
 returns json language sql stable security definer set search_path to 'public'
as $function$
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
        union all select coalesce(rp.user_id::text, 'r' || rp.id::text) from room_players rp where rp.found_ids @> array[f.id]) w),
    'by', public.fid_discoverer(f.id),
    'by_me', exists (select 1 from first_finds ff where ff.film_id = f.id and ff.user_id = auth.uid()))
  from films f where f.id = p_id
$function$;
