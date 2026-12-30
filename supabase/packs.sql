-- Run market.sql first. Film packs: open one to unlock a film card. One free pack a day (UK time), more for coins.
-- Coins are earned in solo rounds and the daily challenge, 1 per film named. Custom games never
-- touch the games table, so they never pay. Coins can't be bought. Everything is decided here,
-- never in the browser.
-- The four packs: price, and the chance in 100 of each kind of card. Royal is always Silver or better, Gold is always Gold or better.
create or replace function public.fid_packs() returns json language sql immutable as $$
  select json_build_array(
    json_build_object('id', 'red', 'price', 25, 'odds', json_build_object('mythic', 0.005, 'legend', 1.5, 'gold', 10.5, 'silver', 33, 'bronze', 55)),
    json_build_object('id', 'green', 'price', 50, 'odds', json_build_object('mythic', 0.01, 'legend', 3, 'gold', 17, 'silver', 42, 'bronze', 38)),
    json_build_object('id', 'blue', 'price', 100, 'odds', json_build_object('mythic', 0.025, 'legend', 7, 'gold', 31, 'silver', 62, 'bronze', 0)),
    json_build_object('id', 'gold', 'price', 250, 'odds', json_build_object('mythic', 0.2, 'legend', 20, 'gold', 80, 'silver', 0, 'bronze', 0)))
$$;
create or replace function public.fid_pack(p_kind text) returns json language plpgsql immutable as $$
declare r json;
begin
  select x into r from json_array_elements(public.fid_packs()) x where x->>'id' = p_kind;
  if r is null then raise exception 'There''s no pack like that.'; end if;
  return r;
end $$;
revoke execute on function public.fid_packs(), public.fid_pack(text) from public, anon, authenticated;
create or replace function public.fid_pack_price() returns int language sql immutable as $$ select 25 $$; -- the red pack

-- A film's card tier: how good it is and how well known. Every film in the game has a card.
-- Films with under 1,000 votes are all Bronze, as a few votes can give a film nobody knows a huge rating.
-- Mythic is hand picked: Eyes Wide Shut, Interstellar, Superbad and Mulholland Drive. 1 pack in 20,000.
create or replace function public.fid_card_tier(p_id bigint, p_rating numeric, p_votes int, p_poster text) returns text
language sql immutable as $$
  select case when p_id in (345, 157336, 8363, 1018) then 'mythic'
    when p_rating is null or p_votes is null or p_votes < 200 then 'bronze'
    when p_rating >= 7.9 and p_votes >= 8000 then 'legend'
    when p_rating >= 7 and p_votes >= 1000 then 'gold'
    when p_rating >= 6.4 then 'silver'
    else 'bronze' end
$$;
drop index if exists public.films_card_tier2; -- must be rebuilt whenever the rule above changes
create index if not exists films_card_tier3 on public.films (public.fid_card_tier(id, rating::numeric, votes, poster));

create table if not exists public.wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins bigint not null default 0 check (coins >= 0),
  free_day date
);
create table if not exists public.film_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  film_id bigint not null references public.films(id) on delete cascade,
  copies int not null default 1,
  got_at timestamptz not null default now(),
  primary key (user_id, film_id)
);
create table if not exists public.coin_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  reason text not null,
  at timestamptz not null default now()
);
create index if not exists coin_log_user on public.coin_log (user_id, at desc);
alter table public.wallets enable row level security;
alter table public.film_cards enable row level security;
alter table public.coin_log enable row level security;
revoke all on public.wallets, public.film_cards, public.coin_log from anon, authenticated;

create or replace function public.fid_add_coins(p_user uuid, p_amount int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_amount = 0 then return; end if;
  -- two steps, as a spend written into the insert would trip the "never below zero" check
  insert into wallets (user_id) values (p_user) on conflict do nothing;
  update wallets set coins = coins + p_amount where user_id = p_user;
  insert into coin_log (user_id, amount, reason) values (p_user, p_amount, p_reason);
end $$;
revoke execute on function public.fid_add_coins(uuid, int, text) from public, anon, authenticated;

-- Pays once, at the moment a game becomes a finished game with an owner.
create or replace function public.fid_pay_game() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int := new.score;
begin
  if new.user_id is null or new.finished_at is null or new.score <= 0 then return new; end if;
  if tg_op = 'UPDATE' then
    if old.finished_at is not null and old.user_id is not null then return new; end if;
  else
    -- a game that arrives already finished was played offline. Those can be faked, so cap what they pay in a day.
    n := least(n, 500 - coalesce((select sum(amount) from coin_log where user_id = new.user_id and reason = 'offline'
                                   and at >= public.fid_today()::timestamp at time zone 'Europe/London'), 0)::int);
    if n <= 0 then return new; end if;
  end if;
  perform public.fid_add_coins(new.user_id, n, case when tg_op = 'INSERT' then 'offline' else 'game' end);
  return new;
end $$;
revoke execute on function public.fid_pay_game() from public, anon, authenticated;
drop trigger if exists games_pay_coins on public.games;
create trigger games_pay_coins after insert or update of finished_at, user_id on public.games
  for each row execute function public.fid_pay_game();

create or replace function public.fid_card_json(p_film bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster, 'rating', f.rating,
    'genre', f.genres[1], 'director', f.director, 'tier', coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze'))
  from films f where f.id = p_film
$$;
revoke execute on function public.fid_card_json(bigint) from public, anon, authenticated;

create or replace function public.packs_info() returns json
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.fid_uid(); w wallets;
begin
  select * into w from wallets where user_id = u;
  return json_build_object('coins', coalesce(w.coins, 0), 'price', public.fid_pack_price(), 'packs', public.fid_packs(),
    'free', w.free_day is distinct from public.fid_today(),
    'next_free', extract(epoch from ((public.fid_today() + 1)::timestamp at time zone 'Europe/London') - now())::int,
    'news', (select count(*) from market_news where user_id = u and not seen),
    'odds', public.fid_packs()->0->'odds',
    'totals', (select json_object_agg(tier, n) from (select tier, count(*) n from film_groups group by 1) x),
    'owned', (select coalesce(json_object_agg(t, n), '{}'::json) from (
                 select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t, count(*) n
                 from film_cards c join films f on f.id = c.film_id where c.user_id = u group by 1) x));
end $$;

-- Picks one film by a pack's odds and gives it to the player
drop function if exists public.open_pack(boolean);
drop function if exists public.open_ten_packs();
drop function if exists public.fid_draw(uuid);
create or replace function public.fid_draw(p_user uuid, p_odds json) returns json
language plpgsql security definer set search_path = public as $$
declare x double precision := random() * 100; m float8 := (p_odds->>'mythic')::float8; l float8 := (p_odds->>'legend')::float8; g float8 := (p_odds->>'gold')::float8; b float8 := (p_odds->>'bronze')::float8;
  t text; fid bigint; n int;
begin
  -- Mythic's sliver comes out of Legend's share. A pack without Bronze or Silver can never fall through to one
  t := case when x < m then 'mythic' when x < l then 'legend' when x < l + g or l + g >= 100 then 'gold' when x < 100 - b or b = 0 then 'silver' else 'bronze' end;
  -- half the Bronze cards and three in four Silvers are well known films, or nearly all of them would be ones few people have heard of
  if random() < (case t when 'bronze' then .5 when 'silver' then .25 else 0 end) then
    select id into fid from films where coalesce(votes, 0) < 1000 and public.fid_card_tier(id, rating::numeric, votes, poster) = t order by random() limit 1;
  end if;
  if fid is null then select id into fid from films where votes >= 1000 and public.fid_card_tier(id, rating::numeric, votes, poster) = t order by random() limit 1; end if;
  if fid is null then raise exception 'Packs aren''t ready yet. Try again soon.'; end if;
  insert into film_cards (user_id, film_id) values (p_user, fid) on conflict (user_id, film_id) do update set copies = film_cards.copies + 1
    returning copies into n; -- doubles are kept, to swap or sell on the market
  return json_build_object('card', public.fid_card_json(fid), 'dup', n > 1, 'copies', n);
end $$;
revoke execute on function public.fid_draw(uuid, json) from public, anon, authenticated;

-- The free daily pack is always the red one
create or replace function public.open_pack(p_free boolean, p_kind text default 'red') returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); w wallets; pack json := public.fid_pack(case when p_free then 'red' else p_kind end); price int := (pack->>'price')::int; r json;
begin
  insert into wallets (user_id) values (u) on conflict do nothing;
  select * into w from wallets where user_id = u for update; -- one pack at a time, so a double tap can't open two
  if p_free then
    if w.free_day = public.fid_today() then raise exception 'You''ve already opened today''s free pack.'; end if;
    update wallets set free_day = public.fid_today() where user_id = u;
  else
    if w.coins < price then raise exception 'You need % coins for this pack.', price; end if;
    perform public.fid_add_coins(u, -price, (pack->>'id') || ' pack');
  end if;
  r := public.fid_draw(u, pack->'odds');
  return json_build_object('card', r->'card', 'dup', r->'dup', 'copies', r->'copies', 'coins', (select coins from wallets where user_id = u));
end $$;

-- Ten packs in one go, at the same price and odds as ten single ones. All ten open or none do.
create or replace function public.open_ten_packs(p_kind text default 'red') returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); pack json := public.fid_pack(p_kind); price int := (pack->>'price')::int * 10; have bigint; all_cards json[] := '{}';
begin
  insert into wallets (user_id) values (u) on conflict do nothing;
  select coins into have from wallets where user_id = u for update;
  if have < price then raise exception 'You need % coins for 10 of these packs.', price; end if;
  perform public.fid_add_coins(u, -price, '10 ' || (pack->>'id') || ' packs');
  for i in 1..10 loop all_cards := all_cards || public.fid_draw(u, pack->'odds'); end loop;
  return json_build_object('cards', to_json(all_cards), 'coins', (select coins from wallets where user_id = u));
end $$;
revoke execute on function public.open_pack(boolean, text), public.open_ten_packs(text) from public, anon;
grant execute on function public.open_pack(boolean, text), public.open_ten_packs(text) to authenticated;

-- The player's own cards, best tier first.
drop function if exists public.my_cards(text, int, int);
create or replace function public.my_cards(p_tier text default null, p_offset int default 0, p_limit int default 60, p_q text default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster, 'rating', rating, 'tier', t, 'copies', copies) order by k desc, rating desc, id), '[]'::json)
  from (select f.id, f.title, f.year, f.poster, f.rating, c.copies, x.t, array_position(array['bronze', 'silver', 'gold', 'legend', 'mythic'], x.t) k
        from film_cards c join films f on f.id = c.film_id,
             lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
        where c.user_id = auth.uid() and (p_tier is null or x.t = p_tier) and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
        order by k desc, f.rating desc, f.id offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 120)) s
$$;
revoke execute on function public.packs_info(), public.my_cards(text, int, int, text) from public, anon;
grant execute on function public.packs_info(), public.my_cards(text, int, int, text) to authenticated;

-- The end screen shows what the round earned
do $$
declare d text := pg_get_functiondef('public.finish_game(uuid)'::regprocedure);
begin
  if d !~ 'wallets' then
    d := replace(d, '''category'', g.category);', '''category'', g.category,' || chr(10) || '    ''coins'', (select coins from wallets where user_id = g.user_id));');
    if d !~ 'wallets' then raise exception 'finish_game not patched'; end if;
    execute d;
  end if;
end $$;
