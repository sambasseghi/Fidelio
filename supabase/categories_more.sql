-- More room categories: Marvel, DC, franchise films, sequels and billion dollar films.
alter table public.films add column if not exists companies text[];

-- One rule for every category, used by both checks below.
create or replace function public.fid_cat_match(f public.films, p_cat text) returns boolean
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
    else false end
$function$;

create or replace function public.fid_cat_ok(p_cat text) returns boolean
language sql immutable set search_path to 'public' as $function$
  select p_cat in ('any', 'best_picture', 'classic', 'marvel', 'dc', 'billion', 'franchise', 'sequels')
      or p_cat ~ '^decade:(1970|1980|1990|2000|2010|2020)$'
      or p_cat in ('genre:Action', 'genre:Adventure', 'genre:Animation', 'genre:Comedy', 'genre:Crime', 'genre:Documentary',
                   'genre:Drama', 'genre:Family', 'genre:Fantasy', 'genre:History', 'genre:Horror', 'genre:Music',
                   'genre:Mystery', 'genre:Romance', 'genre:Science Fiction', 'genre:Thriller', 'genre:War', 'genre:Western')
$function$;

create or replace function public.fid_in_cat(p_film bigint, p_cat text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select p_cat = 'any' or coalesce((select public.fid_cat_match(f, p_cat) from films f where f.id = p_film), false)
$function$;

create or replace function public.fid_cat_ids(p_cat text) returns bigint[]
language sql stable security definer set search_path to 'public' as $function$
  select coalesce(array_agg(f.id), '{}') from films f where public.fid_cat_match(f, p_cat)
$function$;

revoke execute on function public.fid_cat_match(public.films, text) from public, anon, authenticated;
