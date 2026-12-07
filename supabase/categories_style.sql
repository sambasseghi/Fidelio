-- Foreign films (not originally in English) and black and white films.
-- Black and white comes from TMDB's "black and white" keyword, saved by the weekly sync.
alter table public.films add column if not exists bw boolean;

create or replace function public.fid_cat_ok1(p_cat text) returns boolean
language sql immutable set search_path to 'public' as $function$
  select p_cat in ('best_picture', 'classic', 'marvel', 'dc', 'billion', 'franchise', 'sequels', 'foreign', 'bw')
      or p_cat ~ '^decade:(1970|1980|1990|2000|2010|2020)$'
      or p_cat in ('genre:Action', 'genre:Adventure', 'genre:Animation', 'genre:Comedy', 'genre:Crime', 'genre:Documentary',
                   'genre:Drama', 'genre:Family', 'genre:Fantasy', 'genre:History', 'genre:Horror', 'genre:Music',
                   'genre:Mystery', 'genre:Romance', 'genre:Science Fiction', 'genre:Thriller', 'genre:War', 'genre:Western')
$function$;

create or replace function public.fid_cat_match1(f public.films, p_cat text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select case
    when p_cat = 'any' then true
    when p_cat = 'best_picture' then exists (select 1 from film_lists l where l.list = 'best_picture' and l.film_id = f.id)
    when p_cat = 'classic' then f.year < 1970
    when p_cat like 'decade:%' then f.year >= substr(p_cat, 8)::int and f.year < substr(p_cat, 8)::int + 10
    when p_cat like 'genre:%' then f.genres @> array[substr(p_cat, 7)]
    when p_cat = 'marvel' then exists (select 1 from unnest(f.companies) c where c ilike 'Marvel%')
    when p_cat = 'dc' then exists (select 1 from unnest(f.companies) c where c ~* '^DC( |$)')
    when p_cat = 'billion' then f.revenue >= 1000000000
    when p_cat = 'franchise' then f.collection is not null and exists (select 1 from films o where o.collection = f.collection and o.id <> f.id)
    when p_cat = 'sequels' then f.collection is not null and exists (select 1 from films o where o.collection = f.collection and o.released < f.released)
    when p_cat = 'foreign' then f.lang is not null and f.lang <> 'en'
    when p_cat = 'bw' then coalesce(f.bw, false)
    else false end
$function$;

create or replace function public.fid_cat_ids1(c text) returns setof bigint
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if c = 'best_picture' then return query select film_id from film_lists where list = 'best_picture';
  elsif c = 'classic' then return query select id from films where year < 1970;
  elsif c like 'decade:%' then return query select id from films where year >= substr(c, 8)::int and year < substr(c, 8)::int + 10;
  elsif c like 'genre:%' then return query select id from films where genres @> array[substr(c, 7)];
  elsif c = 'marvel' then return query select id from films f where exists (select 1 from unnest(f.companies) x where x ilike 'Marvel%');
  elsif c = 'dc' then return query select id from films f where exists (select 1 from unnest(f.companies) x where x ~* '^DC( |$)');
  elsif c = 'billion' then return query select id from films where revenue >= 1000000000;
  elsif c = 'franchise' then return query
    select id from films where collection in (select collection from films where collection is not null group by collection having count(*) > 1);
  elsif c = 'sequels' then return query
    select id from (select id, released, min(released) over (partition by collection) first_out from films where collection is not null) x
    where released > first_out;
  elsif c = 'foreign' then return query select id from films where lang is not null and lang <> 'en';
  elsif c = 'bw' then return query select id from films where bw;
  end if;
end $$;
