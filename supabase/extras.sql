-- Shiny cards, showcase, themed packs, card exchange, film sets and auctions. Run after offers.sql.

-- ---------- shiny ----------
-- A shiny copy has a minus owner number: -1 is a shiny First Owner, -2 a shiny 2nd Owner. So it stays shiny wherever it goes.
create or replace function public.fid_next(o int) returns int language sql immutable as $$ select case when o < 0 then o - 1 else o + 1 end $$;
create or replace function public.fid_take_card(p_user uuid, p_film bigint, p_owner int default null, p_spare boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare o int[]; k int;
begin
  select owners into o from film_cards where user_id = p_user and film_id = p_film for update;
  -- a duplicate goes before the one in the collection, a plain one before a shiny one, and the most owned first
  select i into k from generate_subscripts(o, 1) i where (p_owner is null or o[i] = p_owner) and (i > 1 or not p_spare) order by i = 1, o[i] < 0, o[i] desc limit 1;
  if k is null then raise exception 'You don''t have that copy of % any more.', coalesce((select title from films where id = p_film), 'the card'); end if;
  if cardinality(o) = 1 then delete from film_cards where user_id = p_user and film_id = p_film;
  -- if the one in the collection goes, the best duplicate takes its place: a shiny one, or the lowest number
  else update film_cards set owners = case when k = 1 then (select array_agg(v order by v > 0, abs(v)) from unnest(o[2:]) v) else o[:k - 1] || o[k + 1:] end, copies = copies - 1 where user_id = p_user and film_id = p_film; end if;
  return o[k];
end $$;
create or replace function public.fid_give_all(p_user uuid, p_cards bigint[], p_owners int[], p_add int) returns void
language plpgsql security definer set search_path = public as $$
begin for i in 1..cardinality(p_cards) loop perform public.fid_give_card(p_user, p_cards[i], case when p_add = 0 then coalesce(p_owners[i], 1) else public.fid_next(coalesce(p_owners[i], 1)) end); end loop; end $$;
do $$ declare d text;
begin
  d := pg_get_functiondef('public.market_buy(bigint,integer)'::regprocedure);
  if d !~ 'fid_next' then execute replace(d, 'l.owner + 1', 'public.fid_next(l.owner)'); end if;
  d := pg_get_functiondef('public.market_answer(bigint,boolean,integer)'::regprocedure);
  if d !~ 'fid_next' then execute replace(replace(d, 'l.owner + 1', 'public.fid_next(l.owner)'), 'o.wants[i], n + 1)', 'o.wants[i], public.fid_next(n))'); end if;
  d := pg_get_functiondef('public.offer_answer(bigint,boolean)'::regprocedure);
  if d !~ 'fid_next' then execute replace(d, 'o.want[i], n + 1)', 'o.want[i], public.fid_next(n))'); end if;
end $$;
-- Shiny duplicates are never part of "sell all"
create or replace function public.fid_bulk(p_user uuid) returns table(film bigint, extra int, value int)
language sql stable security definer set search_path = public as $$
  select * from (select c.film_id, (select count(*) from unnest(c.owners[2:]) v where v > 0)::int e, public.fid_quick(t) q from film_cards c join films f on f.id = c.film_id,
    lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
  where c.user_id = p_user and c.copies > 1 and t in ('bronze', 'silver', 'gold')) z where e > 0
$$;
create or replace function public.quick_sell_all(p_expect int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); total int;
begin
  perform 1 from film_cards where user_id = u and copies > 1 order by film_id for update;
  select coalesce(sum(extra * value), 0) into total from public.fid_bulk(u);
  if total = 0 then raise exception 'You don''t have any duplicates to sell.'; end if;
  if total <> p_expect then raise exception 'Your duplicates have changed. Have another look.'; end if;
  update film_cards c set owners = c.owners[1:1] || array(select v from unnest(c.owners[2:]) v where v < 0), copies = 1 + (select count(*) from unnest(c.owners[2:]) v where v < 0)
    from public.fid_bulk(u) b where c.user_id = u and c.film_id = b.film;
  perform public.fid_add_coins(u, total, 'quick sell');
  return json_build_object('got', total, 'coins', (select coins from wallets where user_id = u));
end $$;
-- Shiny copies quick sell for five times as much. p_kept: true is the copy in the collection, false a duplicate, null either.
create or replace function public.quick_sell_cards(p_films bigint[], p_owners int[], p_kept boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); total int := 0; o int; n int := coalesce(cardinality(p_films), 0); f record;
begin
  if n not between 1 and 500 then raise exception 'Pick between 1 and 500 cards to sell.'; end if;
  if p_kept and (select count(distinct x) from unnest(p_films) x) <> n then raise exception 'Something went wrong there. Try again.'; end if;
  for f in select x.film, x.owner, public.fid_quick(public.fid_card_json(x.film)->>'tier') v from unnest(p_films, p_owners) x(film, owner) order by x.film loop
    if p_kept then select owners[1] into o from film_cards where user_id = u and film_id = f.film for update; else o := f.owner; end if;
    if o is null then raise exception 'You don''t have one of those cards any more. Have another look.'; end if;
    perform public.fid_take_card(u, f.film, o, coalesce(not p_kept, false));
    total := total + f.v * case when o < 0 then 5 else 1 end;
  end loop;
  perform public.fid_add_coins(u, total, 'quick sell');
  return json_build_object('got', total, 'n', n, 'coins', (select coins from wallets where user_id = u));
end $$;

-- ---------- themed packs ----------
create table if not exists public.pack_themes (key text primary key, name text not null, blurb text not null, cat text, ids bigint[], fresh timestamptz);
alter table public.pack_themes enable row level security; revoke all on public.pack_themes from anon, authenticated;
insert into public.pack_themes (key, name, blurb, cat) values
  ('christmas', 'Christmas pack', 'Only Christmas films', null), ('halloween', 'Halloween pack', 'Only horror films', 'genre:Horror'),
  ('valentine', 'Valentine''s pack', 'Only romance films', 'genre:Romance'), ('oscars', 'Oscars pack', 'Only Best Picture winners', 'best_picture'),
  ('scifi', 'Sci fi pack', 'Only science fiction films', 'genre:Science Fiction'), ('animation', 'Animation pack', 'Only animated films', 'genre:Animation'),
  ('eighties', '80s pack', 'Only films from the 80s', 'decade:1980'), ('crime', 'Crime pack', 'Only crime films', 'genre:Crime'), ('marvel', 'Marvel pack', 'Only Marvel films', 'marvel'),
  ('comedy', 'Comedy pack', 'Only comedies', 'genre:Comedy'), ('world', 'World cinema pack', 'Only films not in English', 'foreign'), ('nineties', '90s pack', 'Only films from the 90s', 'decade:1990'),
  ('western', 'Western pack', 'Only westerns', 'genre:Western'), ('dc', 'DC pack', 'Only DC films', 'dc'), ('fantasy', 'Fantasy pack', 'Only fantasy films', 'genre:Fantasy'),
  ('noir', 'Black and white pack', 'Only black and white films', 'bw'), ('billion', 'Blockbuster pack', 'Only films that made a billion dollars', 'billion'), ('mystery', 'Mystery pack', 'Only mystery films', 'genre:Mystery')
on conflict (key) do update set name = excluded.name, blurb = excluded.blurb, cat = excluded.cat;
-- Which theme is on. Seasons first, otherwise a new one every Monday.
create or replace function public.fid_theme_on(d date) returns table(key text, until date) language plpgsql immutable as $$
declare l text[] := array['scifi', 'animation', 'eighties', 'crime', 'marvel', 'comedy', 'world', 'nineties', 'western', 'dc', 'fantasy', 'noir', 'billion', 'mystery']; md int := extract(month from d) * 100 + extract(day from d); mon date := date_trunc('week', d)::date; y int := extract(year from d); e date;
begin
  if md >= 1201 or md <= 105 then return query select 'christmas'::text, make_date(case when md >= 1201 then y + 1 else y end, 1, 6);
  elsif md between 1018 and 1102 then return query select 'halloween'::text, make_date(y, 11, 3);
  elsif md between 207 and 216 then return query select 'valentine'::text, make_date(y, 2, 17);
  elsif md between 301 and 316 then return query select 'oscars'::text, make_date(y, 3, 17);
  else
    e := mon + 7; -- a season starting midweek cuts the week short
    e := least(e, case when d < make_date(y, 2, 7) then make_date(y, 2, 7) when d < make_date(y, 3, 1) then make_date(y, 3, 1) when d < make_date(y, 10, 18) then make_date(y, 10, 18) else make_date(y, 12, 1) end);
    return query select l[1 + ((mon - date '2027-01-04') / 7 % 14 + 14) % 14], e;
  end if;
end $$;
-- The films in a theme, worked out again once a week
create or replace function public.fid_theme_ids(p_key text) returns bigint[]
language plpgsql security definer set search_path = public as $$
declare t pack_themes;
begin
  select * into t from pack_themes where key = p_key;
  if t.key is null then return '{}'; end if;
  if t.ids is null or t.fresh < now() - interval '7 days' then
    if p_key = 'christmas' then
      select array_agg(id) into t.ids from films where votes >= 300 and (title ~* '\m(christmas|xmas|santa|grinch|scrooge|nutcracker|polar express|krampus|klaus|gremlins)\M' or title ~* '^home (sweet home )?alone' or title in ('Elf', 'Jingle All the Way', 'Love Actually', 'Die Hard', 'It''s a Wonderful Life', 'Miracle on 34th Street') or overview ~* '\m(christmas|santa claus)\M')
        -- set at Christmas for a scene, or a character with that name, but not really Christmas films
        and title !~ '^(The Expendables|The Impossible|Scent of a Woman|Batman: The Long Halloween|ATM$|Taxi 3|Human Capital|Battle Royale|Teen Titans Go|Cyrano, My Love|Elvis & Nixon|Hardware|Silver Skates|The Tunnel|The Tower|Falling in Love|The Sure Thing|A Good Doctor|Less Than Zero|Dearest Relatives|8 Women|Inside$|The Disappearance of Haruhi|Guarding Stars)' and not (title = 'The Snowman' and year = 2017);
    else select array_agg(f.id) into t.ids from films f where f.id = any (public.fid_cat_ids(t.cat)) and f.votes >= 1000; end if;
    update pack_themes set ids = t.ids, fresh = now() where key = p_key;
  end if;
  return t.ids;
end $$;
-- Best Picture winners and black and white films are nearly all Gold, so those two cost more and only have Gold and Legend. Mythics are only promised where the theme has one.
create or replace function public.fid_theme() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', 'theme', 'key', t.key, 'name', t.name, 'blurb', t.blurb, 'price', case when rich then 200 else 75 end, 'until', extract(epoch from (o.until::timestamp at time zone 'Europe/London') - now())::int,
    'odds', json_build_object('mythic', case when t.key in ('scifi', 'comedy', 'nineties', 'mystery') then 0.015 else 0 end, 'legend', case when rich then 10 else 5 end, 'gold', case when rich then 90 else 27 end,
      'silver', case when rich then 0 else 48 end, 'bronze', case when rich then 0 else 20 end, 'shiny', case when rich then 5 else 4 end, 'pool', t.key))
  from public.fid_theme_on(public.fid_today()) o join pack_themes t on t.key = o.key cross join lateral (select t.key in ('oscars', 'noir') rich) z
$$;
create or replace function public.fid_packs() returns json language sql immutable as $$
  select json_build_array(
    json_build_object('id', 'red', 'price', 25, 'odds', json_build_object('mythic', 0.005, 'legend', 1.5, 'gold', 10.5, 'silver', 33, 'bronze', 55, 'shiny', 2)),
    json_build_object('id', 'green', 'price', 50, 'odds', json_build_object('mythic', 0.01, 'legend', 3, 'gold', 17, 'silver', 42, 'bronze', 38, 'shiny', 3)),
    json_build_object('id', 'blue', 'price', 100, 'odds', json_build_object('mythic', 0.025, 'legend', 7, 'gold', 31, 'silver', 62, 'bronze', 0, 'shiny', 4)),
    json_build_object('id', 'gold', 'price', 250, 'odds', json_build_object('mythic', 0.2, 'legend', 20, 'gold', 80, 'silver', 0, 'bronze', 0, 'shiny', 6)))
$$;
create or replace function public.fid_pack(p_kind text) returns json
language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if p_kind like 'theme:%' then
    r := public.fid_theme();
    if r->>'key' is distinct from substr(p_kind, 7) then raise exception 'That pack has just finished. Have a look at the new one.'; end if;
    return r;
  end if;
  select x into r from json_array_elements(public.fid_packs()) x where x->>'id' = p_kind;
  if r is null then raise exception 'There''s no pack like that.'; end if;
  return r;
end $$;
create or replace function public.fid_draw(p_user uuid, p_odds json) returns json
language plpgsql security definer set search_path = public as $$
declare x double precision := random() * 100; m float8 := (p_odds->>'mythic')::float8; l float8 := (p_odds->>'legend')::float8; g float8 := (p_odds->>'gold')::float8; b float8 := (p_odds->>'bronze')::float8;
  t text; fid bigint; n int; own int := case when random() * 100 < coalesce((p_odds->>'shiny')::float8, 0) then -1 else 1 end; rk text[] := array['bronze', 'silver', 'gold', 'legend', 'mythic']; pool bigint[];
begin
  -- Mythic's sliver comes out of Legend's share. A pack without Bronze or Silver can never fall through to one
  t := case when x < m then 'mythic' when x < l then 'legend' when x < l + g or l + g >= 100 then 'gold' when x < 100 - b or b = 0 then 'silver' else 'bronze' end;
  if p_odds->>'pool' is not null then
    -- a themed pack: that rarity from the theme, or the closest one it has
    pool := public.fid_theme_ids(p_odds->>'pool');
    select f.id into fid from films f, lateral (select public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster) k) y
      where f.id = any (pool) and (k <> 'mythic' or t = 'mythic') order by abs(array_position(rk, k) - array_position(rk, t)), random() limit 1;
    t := public.fid_card_json(fid)->>'tier';
  -- half the Bronze cards and three in four Silvers are well known films, or nearly all of them would be ones few people have heard of
  elsif random() < (case t when 'bronze' then .5 when 'silver' then .25 else 0 end) then
    select id into fid from films where coalesce(votes, 0) < 1000 and public.fid_card_tier(id, rating::numeric, votes, poster) = t order by random() limit 1;
  end if;
  if fid is null then select id into fid from films where votes >= 1000 and public.fid_card_tier(id, rating::numeric, votes, poster) = t order by random() limit 1; end if;
  if fid is null then raise exception 'Packs aren''t ready yet. Try again soon.'; end if;
  insert into film_cards (user_id, film_id, owners) values (p_user, fid, array[own]) on conflict (user_id, film_id) do update set copies = film_cards.copies + 1, owners = film_cards.owners || own
    returning copies into n;
  return json_build_object('card', public.fid_card_json(fid), 'dup', n > 1, 'quick', public.fid_quick(t) * case when own < 0 then 5 else 1 end, 'copies', n, 'owner', own);
end $$;
do $$ declare d text := pg_get_functiondef('public.open_pack(boolean,text)'::regprocedure);
begin if d !~ '''owner''' then execute replace(d, '''quick'', r->''quick'',', '''quick'', r->''quick'', ''owner'', r->''owner'','); end if; end $$;

-- ---------- card exchange ----------
-- Ten cards of one rarity for one of the next
create or replace function public.exchange_cards(p_tier text, p_films bigint[], p_owners int[]) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); up text := case p_tier when 'bronze' then 'silver' when 'silver' then 'gold' when 'gold' then 'legend' end; r json;
begin
  if up is null then raise exception 'You can''t exchange those.'; end if;
  if coalesce(cardinality(p_films), 0) <> 10 or cardinality(p_owners) is distinct from 10 then raise exception 'Pick 10 cards.'; end if;
  if exists (select 1 from unnest(p_films) x where public.fid_card_json(x)->>'tier' is distinct from p_tier) then raise exception 'One of those is a different rarity. Pick again.'; end if;
  for i in 1..10 loop perform public.fid_take_card(u, p_films[i], p_owners[i]); end loop;
  r := public.fid_draw(u, json_build_object('mythic', 0, 'legend', case when up = 'legend' then 100 else 0 end, 'gold', case when up = 'gold' then 100 else 0 end, 'silver', 0, 'bronze', 0, 'shiny', 4));
  return (r::jsonb || jsonb_build_object('coins', coalesce((select coins from wallets where user_id = u), 0)))::json;
end $$;

-- ---------- film sets ----------
-- The best known films of each franchise (up to 12) and director (up to 8). Worked out again once a week.
create table if not exists public.film_sets (key text primary key, kind text not null, name text not null, ids bigint[] not null, reward int not null);
create table if not exists public.set_claims (user_id uuid not null references auth.users(id) on delete cascade, key text not null, name text not null, half_at timestamptz, full_at timestamptz, primary key (user_id, key));
alter table public.film_sets enable row level security; alter table public.set_claims enable row level security;
revoke all on public.film_sets, public.set_claims from anon, authenticated;
create or replace function public.fid_sets_fresh() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from fid_meta where k = 'film_sets' and v::timestamptz > now() - interval '7 days') then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('film_sets')) then return; end if;
  create temp table fs on commit drop as
    with g as (select f.id, f.votes, f.released, public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster) t, x.kind, x.name from films f join film_groups fg on fg.id = f.id
        cross join lateral (values ('franchise', fg.franchise), ('director', fg.director)) x(kind, name) where x.name is not null and f.votes >= 1000),
      r as (select *, row_number() over (partition by kind, name order by votes desc) k, count(*) over (partition by kind, name) n from g)
    select kind || ':' || name as key, kind, name, array_agg(id order by released, id) ids,
      (sum(case t when 'mythic' then 1500 when 'legend' then 200 when 'gold' then 50 when 'silver' then 15 else 5 end) / 5)::int * 5 reward
    from r where n >= case kind when 'franchise' then 3 else 5 end and k <= case kind when 'franchise' then 12 else 8 end group by kind, name;
  delete from film_sets where key not in (select key from fs);
  insert into film_sets select * from fs on conflict (key) do update set ids = excluded.ids, reward = excluded.reward, name = excluded.name;
  insert into fid_meta (k, v) values ('film_sets', now()::text) on conflict (k) do update set v = excluded.v;
end $$;
create or replace function public.my_sets(p_kind text default 'franchise', p_q text default null, p_offset int default 0, p_limit int default 20) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid();
begin
  perform public.fid_sets_fresh();
  return (select json_build_object('done', (select count(*) from set_claims where user_id = u and full_at is not null), 'total', (select count(*) from film_sets),
    'sets', (select coalesce(json_agg(json_build_object('key', key, 'name', name, 'have', have, 'total', n, 'reward', reward, 'half', half, 'full', fin) order by ready desc, share desc, have desc, name), '[]'::json) from (
      select s.*, h.have, cardinality(s.ids) n, c.half_at is not null half, c.full_at is not null fin, h.have::float8 / cardinality(s.ids) * case when c.full_at is null then 1 else 0 end share,
        (h.have * 2 >= cardinality(s.ids) and c.half_at is null) or (h.have = cardinality(s.ids) and c.full_at is null) ready
      from film_sets s cross join lateral (select count(*)::int have from film_cards fc where fc.user_id = u and fc.film_id = any (s.ids)) h left join set_claims c on c.user_id = u and c.key = s.key
      where s.kind = p_kind and (coalesce(p_q, '') = '' or strpos(lower(s.name), lower(p_q)) > 0)
      order by ready desc, share desc, have desc, name offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 40)) z)));
end $$;
create or replace function public.set_cards(p_key text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('key', s.key, 'name', s.name, 'kind', s.kind, 'reward', s.reward, 'half', c.half_at is not null, 'full', c.full_at is not null,
    'cards', (select json_agg(public.fid_card_json(i)::jsonb || jsonb_build_object('have', exists (select 1 from film_cards where user_id = auth.uid() and film_id = i), 'sale', (select min(price) from market_listings where film_id = i and status = 'open' and seller <> auth.uid())) order by k) from unnest(s.ids) with ordinality x(i, k)))
  from film_sets s left join set_claims c on c.user_id = auth.uid() and c.key = s.key where s.key = p_key and auth.uid() is not null
$$;
-- A quarter of the reward at half way and the rest for the whole set. Each once per player, and the cards are kept.
create or replace function public.claim_set(p_key text) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); s film_sets; c set_claims; have int; got int := 0; half int;
begin
  select * into s from film_sets where key = p_key; if s.key is null then raise exception 'That set isn''t there any more.'; end if;
  insert into set_claims (user_id, key, name) values (u, p_key, s.name) on conflict do nothing;
  select * into c from set_claims where user_id = u and key = p_key for update;
  select count(*) into have from film_cards where user_id = u and film_id = any (s.ids);
  half := s.reward / 4;
  if c.half_at is null and have * 2 >= cardinality(s.ids) then got := got + half; update set_claims set half_at = now() where user_id = u and key = p_key; end if;
  if c.full_at is null and have = cardinality(s.ids) then got := got + s.reward - half; update set_claims set full_at = now() where user_id = u and key = p_key; end if;
  if got = 0 then raise exception 'You need more of the cards first.'; end if;
  perform public.fid_add_coins(u, got, 'film set');
  return json_build_object('got', got, 'full', have = cardinality(s.ids), 'coins', (select coins from wallets where user_id = u));
end $$;

-- ---------- showcase ----------
alter table public.profiles add column if not exists showcase bigint[] not null default '{}';
create or replace function public.set_showcase(p_film bigint, p_on boolean) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l bigint[];
begin
  select showcase into l from profiles where id = u for update;
  select coalesce(array_agg(x order by i), '{}') into l from unnest(l) with ordinality y(x, i) where x <> p_film and exists (select 1 from film_cards where user_id = u and film_id = x);
  if p_on then
    if not exists (select 1 from film_cards where user_id = u and film_id = p_film) then raise exception 'You don''t have that card any more.'; end if;
    if cardinality(l) >= 5 then raise exception 'Your showcase is full. Take a card out first.'; end if;
    l := l || p_film;
  end if;
  update profiles set showcase = l where id = u;
  return cardinality(l);
end $$;
create or replace function public.player_showcase(p_username text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('hidden', p.hide_cards and p.id is distinct from auth.uid(),
    'cards', case when p.hide_cards and p.id is distinct from auth.uid() then '[]'::json else (select coalesce(json_agg(public.fid_card_json(x)::jsonb || jsonb_build_object('owner', c.owners[1], 'owners', c.owners, 'copies', c.copies) order by i), '[]'::json)
      from unnest(p.showcase) with ordinality y(x, i) join film_cards c on c.user_id = p.id and c.film_id = x) end,
    'sets', (select coalesce(json_agg(name order by full_at desc), '[]'::json) from set_claims where user_id = p.id and full_at is not null))
  from profiles p where p.id = public.fid_user_by_name(p_username) and (not p.banned or p.id = auth.uid())
$$;

-- ---------- auctions ----------
create table if not exists public.auctions (
  id bigint generated always as identity primary key,
  seller uuid not null references auth.users(id) on delete cascade,
  film_id bigint not null references public.films(id) on delete cascade, owner int not null,
  start int not null check (start between 1 and 5000000), bid int check (bid between 1 and 5000000),
  bidder uuid references auth.users(id) on delete set null, bids int not null default 0,
  ends_at timestamptz not null, status text not null default 'open' check (status in ('open', 'sold', 'ended', 'cancelled')), created_at timestamptz not null default now()
);
create index if not exists auctions_open on public.auctions (ends_at) where status = 'open';
create index if not exists auctions_seller on public.auctions (seller, status);
create index if not exists auctions_bidder on public.auctions (bidder, status);
alter table public.auctions enable row level security; revoke all on public.auctions from anon, authenticated;
-- If the seller's account goes, the top bidder gets their coins back. If the top bidder's goes, the bidding starts again.
create or replace function public.fid_auction_gone() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then if old.bidder is not null and new.bidder is null and new.status = 'open' then new.bid := null; new.bids := 0; end if; return new; end if;
  if old.status = 'open' and old.bidder is not null and exists (select 1 from auth.users where id = old.bidder) then perform public.fid_add_coins(old.bidder, old.bid, 'bid back'); end if;
  return old;
end $$;
drop trigger if exists auction_gone on public.auctions;
create trigger auction_gone before delete or update on public.auctions for each row execute function public.fid_auction_gone();
-- Finishes any auctions whose time is up. Called whenever someone looks, so nothing has to run on a timer.
create or replace function public.fid_settle() returns void
language plpgsql security definer set search_path = public as $$
declare a auctions;
begin
  for a in select * from auctions where status = 'open' and ends_at <= now() order by id limit 50 for update skip locked loop
    if a.bidder is null then
      update auctions set status = 'ended' where id = a.id; perform public.fid_give_card(a.seller, a.film_id, a.owner); perform public.fid_news(a.seller, 'a_none', a.film_id, null);
    else
      update auctions set status = 'sold' where id = a.id;
      insert into wallets (user_id) values (a.seller) on conflict do nothing;
      perform public.fid_add_coins(a.seller, a.bid, 'auction'); perform public.fid_give_card(a.bidder, a.film_id, public.fid_next(a.owner));
      perform public.fid_news(a.seller, 'a_sold', a.film_id, a.bidder, a.bid); perform public.fid_news(a.bidder, 'a_won', a.film_id, a.seller, a.bid);
    end if;
  end loop;
end $$;
create or replace function public.auction_start(p_film bigint, p_owner int, p_start int, p_hours int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); nid bigint;
begin
  if p_start is null or p_start not between 1 and 5000000 then raise exception 'Pick a starting price from 1 to 5,000,000 coins.'; end if;
  if p_hours is null or p_hours not in (1, 6, 24, 72) then raise exception 'Pick how long it runs for.'; end if;
  perform pg_advisory_xact_lock(hashtext('market' || u::text));
  if (select count(*) from auctions where seller = u and status = 'open') >= 20 then raise exception 'You can have 20 auctions running at once.'; end if;
  insert into auctions (seller, film_id, owner, start, ends_at) values (u, p_film, public.fid_take_card(u, p_film, p_owner), p_start, now() + make_interval(hours => p_hours)) returning id into nid;
  return json_build_object('id', nid);
end $$;
create or replace function public.auction_bid(p_id bigint, p_amount int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); a auctions; low int;
begin
  perform public.fid_settle();
  select * into a from auctions where id = p_id for update;
  if a.id is null or a.status <> 'open' or a.ends_at <= now() then raise exception 'That auction has finished.'; end if;
  if a.seller = u then raise exception 'That''s your own auction.'; end if;
  if a.bidder = u then raise exception 'You''re already the highest bidder.'; end if;
  if exists (select 1 from player_blocks where user_id = a.seller and other = u) then raise exception 'This player isn''t taking bids from you.'; end if;
  if a.bid >= 5000000 then raise exception 'This one is already at the highest bid there is.'; end if;
  low := case when a.bid is null then a.start else least(5000000, a.bid + greatest(1, ceil(a.bid * .05)::int)) end;
  if p_amount is null or p_amount < low then raise exception 'Bid at least % coins.', low; end if;
  if p_amount > 5000000 then raise exception 'You can bid up to 5,000,000 coins.'; end if;
  insert into wallets (user_id) values (u) on conflict do nothing;
  perform 1 from wallets where user_id in (u, a.bidder) order by user_id for update;
  perform public.fid_spend(u, p_amount, 'bid');
  if a.bidder is not null then perform public.fid_add_coins(a.bidder, a.bid, 'bid back'); perform public.fid_news(a.bidder, 'a_out', a.film_id, u, p_amount); end if;
  -- a bid in the last two minutes adds time, so nobody can snatch it at the last second
  update auctions set bid = p_amount, bidder = u, bids = bids + 1, ends_at = greatest(ends_at, now() + interval '2 minutes') where id = p_id;
  return json_build_object('coins', (select coins from wallets where user_id = u));
end $$;
create or replace function public.auction_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); a auctions;
begin
  select * into a from auctions where id = p_id and seller = u for update;
  if a.id is null or a.status <> 'open' or a.ends_at <= now() then raise exception 'That auction has finished.'; end if;
  if a.bidder is not null then raise exception 'Someone has bid on it, so it has to run to the end.'; end if;
  update auctions set status = 'cancelled' where id = p_id; perform public.fid_give_card(u, a.film_id, a.owner);
end $$;
create or replace function public.auctions_browse(p_view text default 'all', p_q text default null, p_tier text default null, p_sort text default 'ending', p_offset int default 0, p_id bigint default null) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid();
begin
  perform public.fid_settle();
  return (select coalesce(json_agg(json_build_object('id', id, 'seller', who, 'mine', seller = u, 'top', bidder = u, 'owner', owner, 'start', start, 'bid', bid, 'bids', bids, 'left', extract(epoch from ends_at - now())::int,
      'next', case when bid is null then start else least(5000000, bid + greatest(1, ceil(bid * .05)::int)) end, 'have', exists (select 1 from film_cards where user_id = u and film_id = z.film_id), 'card', public.fid_card_json(film_id)) order by k), '[]'::json)
    from (select a.*, p.username who, row_number() over (order by case when p_sort = 'new' then -a.id end, case when p_sort = 'high' then -coalesce(a.bid, a.start) end, a.ends_at, a.id) k
      from auctions a join profiles p on p.id = a.seller join films f on f.id = a.film_id
      where a.status = 'open' and (p_id is null or a.id = p_id) and (p_view <> 'mine' or a.seller = u or a.bidder = u) and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
        and (coalesce(p_tier, '') = '' or coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') = p_tier)
      order by k offset greatest(p_offset, 0) limit 30) z);
end $$;

do $$ declare d text := pg_get_functiondef('public.packs_info()'::regprocedure);
begin
  if d !~ 'fid_theme' then
    d := replace(replace(d, ' STABLE SECURITY DEFINER', ' SECURITY DEFINER'), '''hidden'', (select hide_cards', '''theme'', public.fid_theme(), ''showcase'', (select showcase from profiles where id = u), ''auctions'', (select count(*) from auctions where status = ''open''),
    ''hidden'', (select hide_cards');
    execute regexp_replace(d, '\nbegin\n', E'\nbegin\n  perform public.fid_settle();\n');
  end if;
end $$;
revoke execute on function public.fid_next(int), public.fid_theme_on(date), public.fid_theme_ids(text), public.fid_theme(), public.fid_sets_fresh(), public.fid_auction_gone(), public.fid_settle() from public, anon, authenticated;
revoke execute on function public.exchange_cards(text, bigint[], int[]), public.my_sets(text, text, int, int), public.set_cards(text), public.claim_set(text), public.set_showcase(bigint, boolean), public.player_showcase(text),
  public.auction_start(bigint, int, int, int), public.auction_bid(bigint, int), public.auction_cancel(bigint), public.auctions_browse(text, text, text, text, int, bigint) from public, anon;
grant execute on function public.exchange_cards(text, bigint[], int[]), public.my_sets(text, text, int, int), public.set_cards(text), public.claim_set(text), public.set_showcase(bigint, boolean), public.player_showcase(text),
  public.auction_start(bigint, int, int, int), public.auction_bid(bigint, int), public.auction_cancel(bigint), public.auctions_browse(text, text, text, text, int, bigint) to authenticated;
grant execute on function public.player_showcase(text) to anon;

-- Cards sorted by franchise or director say who owned each copy too, so a shiny one shows
do $$ declare d text := pg_get_functiondef('public.my_card_groups(text, text, text, int, int)'::regprocedure);
begin
  if d !~ '''owners''' then
    execute replace(replace(d, 'c.copies, case when', 'c.copies, c.owners, case when'), '''copies'', x.copies)', '''copies'', x.copies, ''owners'', x.owners)');
  end if;
end $$;

-- A card put aside for one player's next pack. It's used once and then it's gone. The exchange doesn't use it up.
create table if not exists public.next_cards (user_id uuid primary key references auth.users(id) on delete cascade, film_id bigint not null references public.films(id) on delete cascade, owner int not null default 1);
alter table public.next_cards enable row level security; revoke all on public.next_cards from anon, authenticated;
do $$ declare d text := pg_get_functiondef('public.fid_draw(uuid, json)'::regprocedure);
begin
  if d !~ 'next_cards' then
    execute replace(d, '  insert into film_cards (user_id, film_id, owners) values (p_user, fid', '  if p_odds->>''pool'' is not null or m > 0 then
    with s as (delete from next_cards where user_id = p_user returning film_id, owner) select coalesce((select film_id from s), fid), coalesce((select owner from s), own) into fid, own;
    t := public.fid_card_json(fid)->>''tier'';
  end if;
  insert into film_cards (user_id, film_id, owners) values (p_user, fid');
  end if;
end $$;
