-- The collection sorted by franchise or director. The film data splits big franchises up (the Avengers apart
-- from Iron Man, nine kinds of Star Trek), so those are joined here. Worked out once each time the film list changes.
create or replace function public.fid_franchise(p_col text, p_title text, p_marvel boolean, p_dc boolean) returns text
language sql immutable as $$
  select case
    when p_marvel then 'Marvel'
    when p_dc or c ~* '^(batman|superman|the batman|swamp thing)' or p_title in ('Catwoman', 'Supergirl') then 'DC'
    when c ~* '^star wars' or p_title ~* '^star wars|a star wars story' then 'Star Wars'
    when c ~* '^(harry potter|fantastic beasts)' then 'Wizarding World'
    when c ~* '^the (lord of the rings|hobbit)' or p_title ~* '^the lord of the rings' then 'Middle-earth'
    when c ~* '^star trek' then 'Star Trek'
    when c ~* '^planet of the apes' or p_title = 'Planet of the Apes' then 'Planet of the Apes'
    when c ~* '^(alien|prometheus)\M' then 'Alien'
    when c ~* '^(predator|avp)' or p_title ~* '^predator:' then 'Predator'
    when c ~* '^(godzilla|king kong|monsterverse|kong)' or p_title ~* '^(godzilla|shin godzilla|king kong)' then 'Godzilla and Kong'
    when c ~* '^(the conjuring|annabelle|the nun) ' then 'The Conjuring'
    when c ~* '^(despicable me|minions)' then 'Despicable Me'
    when c ~* '^(rocky|creed) collection' then 'Rocky and Creed'
    when c ~* '^(shrek|puss in boots)' then 'Shrek'
    when c ~* '^transformers' or p_title ~* '^(transformers|bumblebee$)' then 'Transformers'
    when c ~* '^ocean''s' or p_title = 'Ocean''s Eight' then 'Ocean''s'
    when c ~* '^asterix' then 'Asterix and Obelix'
    else nullif(btrim(regexp_replace(regexp_replace(c, '\s*\([^)]*\)', '', 'g'), '\s*[-:]?\s*(the\s+)?collection$', '', 'i')), '') end
  from (select coalesce(p_col, '') c) x
$$;
-- "Joel Coen and Ethan Coen" and "Ethan Coen and Joel Coen" are the same pair
create or replace function public.fid_director_key(p text) returns text language sql immutable as $$
  select string_agg(d, ' and ' order by d) from regexp_split_to_table(nullif(btrim(p), ''), '\s*(,|\sand\s|&)\s*') d where d <> ''
$$;
drop materialized view if exists public.film_groups;
create materialized view public.film_groups as
  with cat as materialized (select public.fid_cat_ids('marvel') marvel, public.fid_cat_ids('dc') dc),
  m as materialized (select unnest(marvel) id from cat), d as materialized (select unnest(dc) id from cat),
  p as (
    select f.id, public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster) tier, public.fid_director_key(f.director) director,
      public.fid_franchise(f.collection, f.title, f.id in (select id from m), f.id in (select id from d)) fr
    from films f where f.votes >= 1000 and public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster) is not null
  )
  select id, tier, director, case when count(*) over (partition by fr) > 1 then fr end franchise from p;
create unique index film_groups_id on public.film_groups (id);
revoke all on public.film_groups from anon, authenticated;

create or replace function public.my_card_groups(p_by text, p_tier text default null, p_q text default null, p_offset int default 0, p_limit int default 20) returns json
language sql stable security definer set search_path = public as $$
  with mine as (
    select f.id, f.title, f.year, f.poster, f.rating, f.released, c.copies, case when p_by = 'director' then g.director else g.franchise end name,
      coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t
    from film_cards c join films f on f.id = c.film_id left join film_groups g on g.id = f.id where c.user_id = auth.uid()
  ), hit as (
    select * from mine where (p_tier is null or t = p_tier)
      and (coalesce(p_q, '') = '' or strpos(lower(title), lower(p_q)) > 0 or strpos(lower(coalesce(name, '')), lower(p_q)) > 0)
  ), tot as (
    select case when p_by = 'director' then director else franchise end name, count(*) n from film_groups where p_tier is null or tier = p_tier group by 1
  ), grp as (
    select h.name, count(*) hits, (select count(*) from mine m where m.name is not distinct from h.name and (p_tier is null or m.t = p_tier)) have
    from hit h group by h.name
  ), page as (
    select g.name, g.have, tot.n total, row_number() over (order by g.name is null, g.have desc, tot.n desc, g.name) k
    from grp g left join tot on tot.name = g.name order by k offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 40)
  )
  select coalesce(json_agg(json_build_object('name', p.name, 'have', p.have, 'total', coalesce(p.total, p.have), 'cards',
    (select json_agg(json_build_object('id', x.id, 'title', x.title, 'year', x.year, 'poster', x.poster, 'rating', x.rating, 'tier', x.t, 'copies', x.copies) order by x.released, x.id)
     from (select * from hit h where h.name is not distinct from p.name order by h.released, h.id limit 300) x)) order by p.k), '[]'::json) from page p
$$;
revoke execute on function public.my_card_groups(text, text, text, int, int), public.fid_franchise(text, text, boolean, boolean), public.fid_director_key(text) from public, anon, authenticated;
grant execute on function public.my_card_groups(text, text, text, int, int) to authenticated;

create or replace function public.refresh_film_index() returns text
language plpgsql security definer set search_path = public as $$
declare v text := to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');
begin
  perform public.fid_clean_names();
  refresh materialized view public.film_keys;
  refresh materialized view public.film_alts;
  -- only when films have changed, so adding a name on the admin page stays quick
  if (select max(updated_at)::text from films) is distinct from (select fm.v from fid_meta fm where fm.k = 'film_groups') then
    refresh materialized view public.film_groups;
    insert into fid_meta (k, v) select 'film_groups', max(updated_at)::text from films on conflict (k) do update set v = excluded.v;
  end if;
  insert into fid_meta (k, v) values ('film_index', v) on conflict (k) do update set v = excluded.v;
  return v;
end $$;
