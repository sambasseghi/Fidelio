-- Several categories at once, stored comma separated in rooms.category.
-- Categories of the same kind count if any of them matches (Marvel or DC, Horror or Comedy).
-- Different kinds must all match (Horror films from the 1980s).

create or replace function public.fid_cat_group(c text) returns text
language sql immutable as $$
  select case when c in ('marvel', 'dc', 'franchise', 'sequels') then 'franchise'
              when c = 'classic' or c like 'decade:%' then 'era'
              when c like 'genre:%' then 'genre'
              else c end
$$;

-- The single category rule, as before.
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
    else false end
$function$;

create or replace function public.fid_cat_match(f public.films, p_cat text) returns boolean
language sql stable security definer set search_path to 'public' as $function$
  select p_cat = 'any' or not exists (
    select 1 from unnest(string_to_array(p_cat, ',')) c
    group by public.fid_cat_group(c)
    having not bool_or(coalesce(public.fid_cat_match1(f, c), false)))
$function$;

create or replace function public.fid_cat_ok1(p_cat text) returns boolean
language sql immutable set search_path to 'public' as $function$
  select p_cat in ('best_picture', 'classic', 'marvel', 'dc', 'billion', 'franchise', 'sequels')
      or p_cat ~ '^decade:(1970|1980|1990|2000|2010|2020)$'
      or p_cat in ('genre:Action', 'genre:Adventure', 'genre:Animation', 'genre:Comedy', 'genre:Crime', 'genre:Documentary',
                   'genre:Drama', 'genre:Family', 'genre:Fantasy', 'genre:History', 'genre:Horror', 'genre:Music',
                   'genre:Mystery', 'genre:Romance', 'genre:Science Fiction', 'genre:Thriller', 'genre:War', 'genre:Western')
$function$;

create or replace function public.fid_cat_ok(p_cat text) returns boolean
language sql immutable set search_path to 'public' as $function$
  select p_cat = 'any' or (
    length(p_cat) <= 600
    and (select bool_and(public.fid_cat_ok1(c)) and count(*) = count(distinct c) from unnest(string_to_array(p_cat, ',')) c))
$function$;

revoke execute on function public.fid_cat_match1(public.films, text) from public, anon, authenticated;

-- Faster lists of a category's films, worked out as sets rather than film by film.
create index if not exists films_collection_idx on public.films (collection) where collection is not null;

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
  end if;
end $$;

create or replace function public.fid_cat_ids(p_cat text) returns bigint[]
language plpgsql stable security definer set search_path to 'public' as $$
declare res bigint[]; g record; ids bigint[];
begin
  if p_cat = 'any' then return array(select id from films); end if;
  for g in select public.fid_cat_group(c) k, array_agg(c) cs from unnest(string_to_array(p_cat, ',')) c group by 1 loop
    ids := array(select distinct x from unnest(g.cs) c, lateral public.fid_cat_ids1(c) x);
    res := case when res is null then ids else array(select unnest(res) intersect select unnest(ids)) end;
  end loop;
  return coalesce(res, '{}');
end $$;

revoke execute on function public.fid_cat_ids1(text) from public, anon, authenticated;

-- Imposter rounds pick their film from the category list in one go.
create or replace function public.fid_imp_round(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; fid bigint; ims uuid[]; st uuid; cat bigint[];
begin
  select * into r from rooms where id = p_room for update;
  select count(*) into n from room_players where room = r.id and out_at is null and not left_game;
  if n < 3 then perform public.fid_room_finish(r.id); return; end if;
  if r.category <> 'any' then cat := public.fid_cat_ids(r.category); end if;
  for i in 1..2 loop
    select id into fid from (
      select f.id from films f
      where f.poster is not null and not (f.id = any (r.used_films))
        and (cat is null or f.id in (select unnest(cat)))
      order by f.votes desc limit case when r.category = 'any' then 400 else 250 end) x
    order by random() limit 1;
    exit when fid is not null;
    r.used_films := '{}';
  end loop;
  if fid is null then perform public.fid_room_finish(r.id); return; end if;
  select array_agg(id) into ims from (
    select id from room_players where room = r.id and out_at is null and not left_game
    order by random() limit public.fid_imp_k(r.imposters, n)) x;
  select id into st from room_players where room = r.id and out_at is null and not left_game order by seat offset (r.round_no % n) limit 1;
  update rooms set round_no = r.round_no + 1, film_id = fid, hint = public.fid_imp_hint(fid), imps = ims, imposter = ims[1],
    starter = st, turn = st, word_round = 1, log = '[]', votes = '{}', result = null,
    phase = 'reveal', phase_ends_at = now() + interval '10 seconds', turn_ends_at = null,
    used_films = r.used_films || fid
  where id = r.id;
end $$;
