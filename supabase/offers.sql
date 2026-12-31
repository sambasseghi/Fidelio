-- Every copy of a card has an owner number: 1 for whoever packed it, one more each time it changes hands.
-- owners[1] is the copy in the player's collection. The rest are their duplicates.
-- Run after market.sql.
alter table public.film_cards add column if not exists owners int[];
update public.film_cards set owners = array_fill(1, array[copies]) where owners is null;
alter table public.film_cards alter column owners set default '{1}', alter column owners set not null;
alter table public.film_cards drop constraint if exists film_cards_owners, add constraint film_cards_owners check (copies > 0 and cardinality(owners) = copies);
alter table public.market_listings add column if not exists owner int not null default 1;
alter table public.market_offers add column if not exists owners int[] not null default '{}', add column if not exists want_owners int[] not null default '{}';
alter table public.profiles add column if not exists hide_cards boolean not null default false;

create table if not exists public.player_blocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  other uuid not null references auth.users(id) on delete cascade,
  primary key (user_id, other)
);
-- An offer straight from one player to another. What the sender puts in is held until it's answered.
create table if not exists public.card_offers (
  id bigint generated always as identity primary key,
  parent bigint references public.card_offers(id) on delete set null, -- the offer this one counters
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  give bigint[] not null, give_owners int[] not null, give_coins int not null default 0 check (give_coins between 0 and 5000000),
  want bigint[] not null, want_owners int[] not null, want_coins int not null default 0 check (want_coins between 0 and 5000000),
  note text check (char_length(note) <= 150),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'countered', 'withdrawn', 'returned')),
  created_at timestamptz not null default now()
);
create index if not exists card_offers_to on public.card_offers (to_id, status);
create index if not exists card_offers_from on public.card_offers (from_id, created_at desc);
alter table public.player_blocks enable row level security;
alter table public.card_offers enable row level security;
revoke all on public.player_blocks, public.card_offers from anon, authenticated;

-- ---------- moving copies ----------
drop function if exists public.fid_take_card(uuid, bigint);
drop function if exists public.fid_give_card(uuid, bigint);
drop function if exists public.fid_can_give(uuid, bigint, bigint);
-- Takes one copy and says which. A duplicate always goes before the one in the collection, and the most owned first, unless one is asked for.
create or replace function public.fid_take_card(p_user uuid, p_film bigint, p_owner int default null, p_spare boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare o int[]; k int;
begin
  select owners into o from film_cards where user_id = p_user and film_id = p_film for update;
  select i into k from generate_subscripts(o, 1) i where (p_owner is null or o[i] = p_owner) and (i > 1 or not p_spare) order by i = 1, o[i] desc limit 1;
  if k is null then raise exception 'You don''t have that copy of % any more.', coalesce((select title from films where id = p_film), 'the card'); end if;
  if cardinality(o) = 1 then delete from film_cards where user_id = p_user and film_id = p_film;
  -- if the one in the collection goes, the duplicate with the lowest number takes its place
  else update film_cards set owners = case when k = 1 then (select array_agg(v order by v) from unnest(o[2:]) v) else o[:k - 1] || o[k + 1:] end, copies = copies - 1 where user_id = p_user and film_id = p_film; end if;
  return o[k];
end $$;
create or replace function public.fid_give_card(p_user uuid, p_film bigint, p_owner int) returns void
language sql security definer set search_path = public as $$
  insert into film_cards (user_id, film_id, owners) values (p_user, p_film, array[p_owner])
  on conflict (user_id, film_id) do update set owners = film_cards.owners || excluded.owners, copies = film_cards.copies + 1
$$;
create or replace function public.fid_can_give(p_user uuid, p_film bigint, p_owner int, p_not bigint) returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from film_cards f, unnest(f.owners) o where f.user_id = p_user and f.film_id = p_film and (p_owner is null or o = p_owner))::int
    + (select count(*) from market_listings where seller = p_user and film_id = p_film and status = 'open' and id is distinct from p_not and (p_owner is null or owner = p_owner))::int
$$;
-- One copy from the collection, or off the market if that's where it is
create or replace function public.fid_pull_card(p_user uuid, p_film bigint, p_owner int, p_to uuid, p_not bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare m market_listings;
begin
  if exists (select 1 from film_cards where user_id = p_user and film_id = p_film and (p_owner is null or p_owner = any (owners))) then return public.fid_take_card(p_user, p_film, p_owner); end if;
  select * into m from market_listings where seller = p_user and film_id = p_film and status = 'open' and id is distinct from p_not and (p_owner is null or owner = p_owner) order by id limit 1 for update;
  if m.id is null then raise exception 'You don''t have that copy of % any more.', coalesce((select title from films where id = p_film), 'the card'); end if;
  update market_listings set status = case when p_to is null then 'cancelled' else 'swapped' end, buyer = p_to, closed_at = now() where id = m.id;
  perform public.fid_offers_back(m.id, m.film_id, p_user);
  return m.owner;
end $$;
create or replace function public.fid_give_all(p_user uuid, p_cards bigint[], p_owners int[], p_add int) returns void
language plpgsql security definer set search_path = public as $$
begin for i in 1..cardinality(p_cards) loop perform public.fid_give_card(p_user, p_cards[i], coalesce(p_owners[i], 1) + p_add); end loop; end $$;
create or replace function public.fid_cards_json(p_cards bigint[], p_owners int[]) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(public.fid_card_json(c)::jsonb || jsonb_build_object('owner', coalesce(p_owners[i], 1)) order by i), '[]'::json) from unnest(p_cards) with ordinality x(c, i)
$$;
-- Are all of these copies there to be given? Names the first that isn't.
create or replace function public.fid_check_cards(p_user uuid, p_cards bigint[], p_owners int[], p_not bigint) returns void
language plpgsql stable security definer set search_path = public as $$
declare w record;
begin
  for w in select c, o, count(*) n from unnest(p_cards, p_owners) x(c, o) group by c, o loop
    if public.fid_can_give(p_user, w.c, w.o, p_not) < w.n then raise exception 'They don''t have that copy of % any more.', coalesce((select title from films where id = w.c), 'one of those cards'); end if;
  end loop;
end $$;
create or replace function public.fid_offer_back(p_offer bigint, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o market_offers;
begin
  update market_offers set status = p_status where id = p_offer and status = 'open' returning * into o;
  if o.id is null then return; end if;
  perform public.fid_give_all(o.player, o.cards, o.owners, 0);
  perform public.fid_add_coins(o.player, o.coins, 'offer back');
end $$;
create or replace function public.fid_direct_back(p_offer bigint, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o card_offers;
begin
  update card_offers set status = p_status where id = p_offer and status = 'open' returning * into o;
  if o.id is null then return; end if;
  perform public.fid_give_all(o.from_id, o.give, o.give_owners, 0);
  perform public.fid_add_coins(o.from_id, o.give_coins, 'offer back');
end $$;
create or replace function public.fid_direct_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'open' and exists (select 1 from auth.users where id = old.from_id) then
    perform public.fid_give_all(old.from_id, old.give, old.give_owners, 0);
    perform public.fid_add_coins(old.from_id, old.give_coins, 'offer back');
  end if;
  return old;
end $$;
drop trigger if exists card_offer_gone on public.card_offers;
create trigger card_offer_gone before delete on public.card_offers for each row execute function public.fid_direct_gone();

-- ---------- duplicates ----------
create or replace function public.fid_quick(p_tier text) returns int language sql immutable as $$
  select case p_tier when 'mythic' then 2500 when 'legend' then 100 when 'gold' then 20 when 'silver' then 5 else 2 end
$$;
-- Swaps a duplicate into the collection
create or replace function public.card_keep(p_film bigint, p_owner int) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); o int[]; k int;
begin
  select owners into o from film_cards where user_id = u and film_id = p_film for update;
  k := array_position(o, p_owner);
  if k is null then raise exception 'You don''t have that copy any more.'; end if;
  update film_cards set owners = array[p_owner] || o[:k - 1] || o[k + 1:] where user_id = u and film_id = p_film;
end $$;
-- Sells duplicates straight away for a few coins. It can never take the copy in the collection.
create or replace function public.quick_sell(p_films bigint[], p_owners int[]) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); total int := 0; v int;
begin
  if coalesce(cardinality(p_films), 0) not between 1 and 50 then raise exception 'Pick a duplicate to sell.'; end if;
  for i in 1..cardinality(p_films) loop
    perform public.fid_take_card(u, p_films[i], p_owners[i], true);
    select public.fid_quick(public.fid_card_json(p_films[i])->>'tier') into v; total := total + v;
  end loop;
  perform public.fid_add_coins(u, total, 'quick sell');
  return json_build_object('got', total, 'coins', (select coins from wallets where user_id = u));
end $$;
-- Every Bronze, Silver and Gold duplicate at once. Legends and Mythics have to be sold one at a time.
create or replace function public.fid_bulk(p_user uuid) returns table(film bigint, extra int, value int)
language sql stable security definer set search_path = public as $$
  select c.film_id, c.copies - 1, public.fid_quick(t) from film_cards c join films f on f.id = c.film_id,
    lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
  where c.user_id = p_user and c.copies > 1 and t in ('bronze', 'silver', 'gold')
$$;
create or replace function public.quick_sell_all(p_expect int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); total int;
begin
  perform 1 from film_cards where user_id = u and copies > 1 order by film_id for update;
  select coalesce(sum(extra * value), 0) into total from public.fid_bulk(u);
  if total = 0 then raise exception 'You don''t have any duplicates to sell.'; end if;
  if total <> p_expect then raise exception 'Your duplicates have changed. Have another look.'; end if;
  update film_cards c set owners = c.owners[1:1], copies = 1 from public.fid_bulk(u) b where c.user_id = u and c.film_id = b.film;
  perform public.fid_add_coins(u, total, 'quick sell');
  return json_build_object('got', total, 'coins', (select coins from wallets where user_id = u));
end $$;

-- ---------- packs ----------
do $$ declare d text := pg_get_functiondef('public.fid_draw(uuid,json)'::regprocedure);
begin
  if d !~ 'owners' then
    d := replace(d, 'set copies = film_cards.copies + 1', 'set copies = film_cards.copies + 1, owners = film_cards.owners || 1');
    d := replace(d, '''dup'', n > 1,', '''dup'', n > 1, ''quick'', public.fid_quick(t),');
    execute d;
  end if;
end $$;
do $$ declare d text := pg_get_functiondef('public.open_pack(boolean,text)'::regprocedure);
begin
  if d !~ 'quick' then execute replace(d, '''dup'', r->''dup'',', '''dup'', r->''dup'', ''quick'', r->''quick'','); end if;
end $$;
do $$ declare d text := pg_get_functiondef('public.packs_info()'::regprocedure);
begin
  if d !~ 'fid_bulk' then
    execute replace(d, '''odds'', public.fid_packs()->0->''odds'',', '''odds'', public.fid_packs()->0->''odds'',
    ''offers'', (select count(*) from market_news where user_id = u and not seen and kind like ''d\_%''),
    ''dups'', (select coalesce(sum(copies - 1), 0) from film_cards where user_id = u),
    ''bulk'', (select json_build_object(''n'', coalesce(sum(extra), 0), ''coins'', coalesce(sum(extra * value), 0)) from public.fid_bulk(u)),
    ''hidden'', (select hide_cards from profiles where id = u),');
  end if;
end $$;
drop function if exists public.my_cards(text, int, int, text);
create or replace function public.my_cards(p_tier text default null, p_offset int default 0, p_limit int default 60, p_q text default null, p_dups boolean default false) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster, 'rating', rating, 'tier', t, 'copies', copies, 'owners', owners) order by k desc, rating desc, id), '[]'::json)
  from (select f.id, f.title, f.year, f.poster, f.rating, c.copies, c.owners, x.t, array_position(array['bronze', 'silver', 'gold', 'legend', 'mythic'], x.t) k
        from film_cards c join films f on f.id = c.film_id,
             lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
        where c.user_id = auth.uid() and (p_tier is null or x.t = p_tier) and (not p_dups or c.copies > 1) and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
        order by k desc, f.rating desc, f.id offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 120)) s
$$;

-- ---------- the market, now with owner numbers ----------
create or replace function public.market_price(p_film bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'low', (select min(l.price) from market_listings l where l.film_id = p_film and l.status = 'open'),
    'open', (select count(*) from market_listings l where l.film_id = p_film and l.status = 'open'),
    'last', (select l.price from market_listings l where l.film_id = p_film and l.status = 'sold' order by l.closed_at desc limit 1),
    'copies', coalesce((select copies from film_cards where user_id = auth.uid() and film_id = p_film), 0),
    'owners', (select owners from film_cards where user_id = auth.uid() and film_id = p_film),
    'quick', public.fid_quick(public.fid_card_json(p_film)->>'tier'))
$$;
drop function if exists public.market_list(bigint, int);
create or replace function public.market_list(p_film bigint, p_price int default null, p_owner int default null) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); nid bigint;
begin
  if p_price is not null and (p_price < 1 or p_price > 5000000) then raise exception 'Pick a price from 1 to 5,000,000 coins.'; end if;
  perform pg_advisory_xact_lock(hashtext('market' || u::text));
  if (select count(*) from market_listings where seller = u and status = 'open') >= 50 then raise exception 'You can have 50 cards on the market at once.'; end if;
  insert into market_listings (seller, film_id, price, owner) values (u, p_film, p_price, public.fid_take_card(u, p_film, p_owner)) returning id into nid;
  return json_build_object('id', nid);
end $$;
create or replace function public.market_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings;
begin
  select * into l from market_listings where id = p_id and seller = u for update;
  if l.id is null or l.status <> 'open' then raise exception 'That card isn''t on the market any more.'; end if;
  update market_listings set status = 'cancelled', closed_at = now() where id = p_id;
  perform public.fid_offers_back(p_id, l.film_id, u);
  perform public.fid_give_card(u, l.film_id, l.owner);
end $$;
do $$ declare d text := pg_get_functiondef('public.market_buy(bigint,integer)'::regprocedure);
begin
  if d !~ 'l.owner' then execute replace(d, 'fid_give_card(u, l.film_id)', 'fid_give_card(u, l.film_id, l.owner + 1)'); end if;
end $$;
create or replace function public.trade_cards(p_id bigint, p_q text default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster, 'rating', rating, 'tier', t, 'copies', cardinality(owners), 'owners', owners) order by k desc, rating desc, id), '[]'::json)
  from (select f.id, f.title, f.year, f.poster, f.rating, h.owners, x.t, array_position(array['bronze', 'silver', 'gold', 'legend', 'mythic'], x.t) k
        from market_listings l join profiles p on p.id = l.seller and not p.hide_cards
          cross join lateral (select film_id, array_agg(o order by o) owners from (
              select film_id, unnest(film_cards.owners) o from film_cards where user_id = l.seller
              union all select film_id, owner from market_listings where seller = l.seller and status = 'open' and id <> l.id) a group by film_id) h
          join films f on f.id = h.film_id
          cross join lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
        where l.id = p_id and l.status = 'open' and auth.uid() is not null and l.seller <> auth.uid() and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
        order by k desc, f.rating desc, f.id limit 120) s
$$;
drop function if exists public.market_offer(bigint, bigint[], int, bigint[]);
create or replace function public.market_offer(p_id bigint, p_cards bigint[], p_coins int default 0, p_wants bigint[] default '{}', p_owners int[] default null, p_want_owners int[] default null) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings; mine bigint[] := coalesce(p_cards, '{}'); wants bigint[] := coalesce(p_wants, '{}'); mo int[] := '{}';
begin
  if cardinality(mine) > 10 then raise exception 'You can offer up to 10 cards.'; end if;
  if cardinality(wants) > 9 then raise exception 'You can ask for up to 10 cards.'; end if;
  if coalesce(p_coins, 0) < 0 or p_coins > 5000000 then raise exception 'You can add up to 5,000,000 coins.'; end if;
  if cardinality(mine) = 0 and coalesce(p_coins, 0) = 0 then raise exception 'Add a card or some coins to your side.'; end if;
  if cardinality(wants) > 0 and cardinality(wants) is distinct from cardinality(p_want_owners) then raise exception 'Refresh the page to make this trade.'; end if;
  select * into l from market_listings where id = p_id for update;
  if l.id is null or l.status <> 'open' then raise exception 'Too late. That card has gone.'; end if;
  if l.seller = u then raise exception 'That''s your own card.'; end if;
  if exists (select 1 from player_blocks where user_id = l.seller and other = u) then raise exception 'This player isn''t taking offers from you.'; end if;
  if exists (select 1 from market_offers where listing_id = p_id and player = u and status = 'open') then raise exception 'You already have a trade in for this card.'; end if;
  if (select count(*) from market_offers where player = u and status = 'open') >= 20 then raise exception 'You can have 20 trades in at once.'; end if;
  perform public.fid_check_cards(l.seller, wants, p_want_owners, p_id);
  for i in 1..cardinality(mine) loop mo := mo || public.fid_take_card(u, mine[i], p_owners[i]); end loop;
  perform public.fid_spend(u, coalesce(p_coins, 0), 'offer');
  insert into market_offers (listing_id, player, cards, coins, wants, owners, want_owners) values (p_id, u, mine, coalesce(p_coins, 0), wants, mo, coalesce(p_want_owners, '{}'));
  perform public.fid_news(l.seller, 'offer', l.film_id, u);
end $$;
create or replace function public.market_answer(p_offer bigint, p_yes boolean, p_wants int default 0) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings; o market_offers; n int;
begin
  perform pg_advisory_xact_lock(hashtext('market' || u::text));
  select ml.* into l from market_listings ml where ml.id = (select listing_id from market_offers where id = p_offer) and ml.seller = u for update;
  if l.id is null or l.status <> 'open' then raise exception 'That card isn''t on the market any more.'; end if;
  select * into o from market_offers where id = p_offer and status = 'open' for update;
  if o.id is null then raise exception 'That trade was taken back.'; end if;
  if not p_yes then
    perform public.fid_offer_back(o.id, 'declined');
    perform public.fid_news(o.player, 'declined', l.film_id, u);
    return;
  end if;
  -- a page left open since before trades could ask for more cards wouldn't have shown them
  if cardinality(o.wants) <> coalesce(p_wants, 0) then raise exception 'Refresh the page to see everything in this trade.'; end if;
  update market_offers set status = 'accepted' where id = o.id;
  -- if any of the other cards asked for have gone, none of this happens
  for i in 1..cardinality(o.wants) loop
    n := public.fid_pull_card(u, o.wants[i], o.want_owners[i], o.player, l.id);
    perform public.fid_give_card(o.player, o.wants[i], n + 1);
  end loop;
  update market_listings set status = 'swapped', buyer = o.player, closed_at = now() where id = l.id;
  perform public.fid_give_all(u, o.cards, o.owners, 1);
  perform public.fid_add_coins(u, o.coins, 'market');
  perform public.fid_give_card(o.player, l.film_id, l.owner + 1);
  perform public.fid_news(o.player, 'accepted', l.film_id, u);
  perform public.fid_offers_back(l.id, l.film_id, u);
end $$;
do $$ declare d text := pg_get_functiondef('public.market_browse(text,text,text,bigint,integer)'::regprocedure);
begin
  if d !~ 'x.owner' then
    d := replace(d, '''card'', public.fid_card_json(x.film_id),', '''owner'', x.owner, ''card'', public.fid_card_json(x.film_id),');
    execute replace(d, 'select l.id, l.price, l.film_id,', 'select l.id, l.price, l.film_id, l.owner,');
  end if;
end $$;
do $$ declare d text := pg_get_functiondef('public.market_mine()'::regprocedure);
begin
  if d !~ 'fid_cards_json' then
    d := replace(d, '(select coalesce(json_agg(public.fid_card_json(c)), ''[]''::json) from unnest(o.cards) c)', 'public.fid_cards_json(o.cards, o.owners)');
    d := replace(d, '(select coalesce(json_agg(public.fid_card_json(c)), ''[]''::json) from unnest(o.wants) c)', 'public.fid_cards_json(o.wants, o.want_owners)');
    d := replace(d, '''card'', public.fid_card_json(l.film_id)', '''owner'', l.owner, ''card'', public.fid_card_json(l.film_id)');
    d := replace(d, 'where mn.user_id = u order by', 'where mn.user_id = u and mn.kind not like ''d\_%'' order by');
    execute replace(d, 'where user_id = u and not seen;', 'where user_id = u and not seen and kind not like ''d\_%'';');
  end if;
end $$;

-- ---------- other players' collections ----------
create or replace function public.player_cards(p_username text, p_tier text default null, p_q text default null, p_offset int default 0, p_limit int default 24) returns json
language plpgsql stable security definer set search_path = public as $$
declare p profiles; me uuid := auth.uid();
begin
  select * into p from profiles where id = public.fid_user_by_name(p_username);
  if p.id is null or (p.banned and p.id is distinct from me) then raise exception 'Player not found.'; end if;
  return json_build_object('mine', coalesce(p.id = me, false), 'hidden', p.hide_cards,
    'blocked', exists (select 1 from player_blocks where user_id = me and other = p.id),
    'total', case when not p.hide_cards or p.id = me then (select count(*) from film_cards where user_id = p.id) end,
    'tiers', case when not p.hide_cards or p.id = me then (select json_object_agg(t, n) from (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t, count(*) n from film_cards c join films f on f.id = c.film_id where c.user_id = p.id group by 1) z) end,
    'cards', case when p.hide_cards and p.id is distinct from me then '[]'::json else (
      select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster, 'rating', rating, 'tier', t, 'copies', copies, 'owners', owners) order by k desc, rating desc, id), '[]'::json)
      from (select f.id, f.title, f.year, f.poster, f.rating, c.copies, c.owners, x.t, array_position(array['bronze', 'silver', 'gold', 'legend', 'mythic'], x.t) k
            from film_cards c join films f on f.id = c.film_id, lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
            where c.user_id = p.id and (p_tier is null or x.t = p_tier) and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
            order by k desc, f.rating desc, f.id offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 120)) s) end);
end $$;
create or replace function public.hide_my_cards(p_hide boolean) returns void
language sql security definer set search_path = public as $$ update profiles set hide_cards = p_hide where id = public.fid_uid() $$;

-- ---------- direct offers ----------
-- No links and no abuse, even dressed up with numbers or spaced out. The username list also holds everyday words
-- like "you" and "add", so only its always blocked words are used, plus a few that are rude on their own.
create or replace function public.fid_note_ok(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select p !~* '(https?:|www\.|[a-z0-9]\.(com|net|org|io|gg|me|co|uk|xyz|ly|app|link|tv)\M)' and not exists (
    select 1 from (select w, translate(w, '013457@$!', 'oieastasi') v
        from (select regexp_replace(lower(p), 'cuckoo|basterds', '', 'g') m) y, regexp_split_to_table(m || ' ' || regexp_replace(m, '\m(\w)\W+(?=\w\M)', '\1', 'g'), '[^a-z0-9@$!]+') w where w <> '') x -- film titles
      where x.v in ('anal', 'cock', 'cocks', 'dick', 'dicks', 'cum', 'hoe', 'hoes', 'tit', 'tits', 'kys', 'puta', 'arsehole')
        or exists (select 1 from blocked_terms b where b.kind = 'contains' and (strpos(x.w, b.term) > 0 or strpos(x.v, b.term) > 0)))
$$;
create or replace function public.offer_send(p_to text, p_give bigint[], p_give_owners int[], p_want bigint[], p_want_owners int[],
  p_give_coins int default 0, p_want_coins int default 0, p_note text default null, p_counter bigint default null) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); t uuid; o card_offers; give bigint[] := coalesce(p_give, '{}'); want bigint[] := coalesce(p_want, '{}'); own int[] := '{}';
  gc int := coalesce(p_give_coins, 0); wc int := coalesce(p_want_coins, 0); msg text := nullif(btrim(regexp_replace(p_note, '\s+', ' ', 'g')), '');
begin
  if cardinality(give) > 10 or cardinality(want) > 10 then raise exception 'You can have up to 10 cards on each side.'; end if;
  if cardinality(give) <> coalesce(cardinality(p_give_owners), 0) or cardinality(want) <> coalesce(cardinality(p_want_owners), 0) then raise exception 'Something''s missing from that offer. Try again.'; end if;
  if gc not between 0 and 5000000 or wc not between 0 and 5000000 then raise exception 'You can use up to 5,000,000 coins.'; end if;
  if gc > 0 and wc > 0 then raise exception 'Only one side can add coins.'; end if;
  if cardinality(give) = 0 and gc = 0 then raise exception 'Add a card or some coins to your side.'; end if;
  if cardinality(want) = 0 and wc = 0 then raise exception 'Pick something you want back.'; end if;
  if cardinality(give) + cardinality(want) = 0 then raise exception 'Add at least one card.'; end if;
  if char_length(msg) > 150 then raise exception 'Keep your message to 150 characters.'; end if;
  if msg is not null and not public.fid_note_ok(msg) then raise exception 'That message can''t be sent. Try different words, with no links.'; end if;
  perform pg_advisory_xact_lock(hashtext('offers' || u::text));
  if p_counter is not null then
    select * into o from card_offers where id = p_counter and to_id = u for update;
    if o.id is null or o.status <> 'open' then raise exception 'That offer isn''t there any more.'; end if;
    t := o.from_id;
  else
    t := public.fid_user_by_name(p_to);
    if t is null or exists (select 1 from profiles where id = t and banned) then raise exception 'Player not found.'; end if;
    if t = u then raise exception 'You can''t make yourself an offer.'; end if;
    if exists (select 1 from profiles where id = t and hide_cards) then raise exception 'This player keeps their collection private.'; end if;
    if (select count(*) from card_offers where from_id = u and to_id = t and status = 'open') >= 3 then raise exception 'You already have 3 offers in with this player.'; end if;
    if (select count(*) from card_offers where from_id = u and status = 'open') >= 20 then raise exception 'You can have 20 offers in at once.'; end if;
  end if;
  if (select count(*) from card_offers where from_id = u and created_at > now() - interval '1 day') >= 100 then raise exception 'That''s a lot of offers for one day. Try again tomorrow.'; end if;
  if exists (select 1 from player_blocks where user_id = t and other = u) then raise exception 'This player isn''t taking offers from you.'; end if;
  if exists (select 1 from player_blocks where user_id = u and other = t) then raise exception 'You''ve blocked this player. Unblock them first.'; end if;
  -- a counter gives the first player their things back, so they can be asked for again
  if o.id is not null then perform public.fid_direct_back(o.id, 'countered'); end if;
  perform public.fid_check_cards(t, want, p_want_owners, null);
  for i in 1..cardinality(give) loop own := own || public.fid_pull_card(u, give[i], p_give_owners[i], null); end loop;
  perform public.fid_spend(u, gc, 'offer');
  insert into card_offers (parent, from_id, to_id, give, give_owners, give_coins, want, want_owners, want_coins, note) values (o.id, u, t, give, own, gc, want, coalesce(p_want_owners, '{}'), wc, msg);
  perform public.fid_news(t, case when o.id is null then 'd_offer' else 'd_counter' end, coalesce(want[1], give[1]), u);
end $$;
create or replace function public.offer_answer(p_id bigint, p_yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); o card_offers; n int;
begin
  select * into o from card_offers where id = p_id and to_id = u for update;
  if o.id is null or o.status <> 'open' then raise exception 'That offer isn''t there any more.'; end if;
  if not p_yes then
    perform public.fid_direct_back(o.id, 'declined');
    perform public.fid_news(o.from_id, 'd_no', coalesce(o.want[1], o.give[1]), u);
    return;
  end if;
  insert into wallets (user_id) select x from unnest(array[u, o.from_id]) x order by x on conflict do nothing;
  perform 1 from wallets where user_id in (u, o.from_id) order by user_id for update;
  update card_offers set status = 'accepted' where id = o.id;
  for i in 1..cardinality(o.want) loop
    n := public.fid_pull_card(u, o.want[i], o.want_owners[i], o.from_id);
    perform public.fid_give_card(o.from_id, o.want[i], n + 1);
  end loop;
  perform public.fid_spend(u, o.want_coins, 'offer');
  perform public.fid_add_coins(o.from_id, o.want_coins, 'offer');
  perform public.fid_give_all(u, o.give, o.give_owners, 1);
  perform public.fid_add_coins(u, o.give_coins, 'offer');
  perform public.fid_news(o.from_id, 'd_yes', coalesce(o.want[1], o.give[1]), u);
end $$;
create or replace function public.offer_withdraw(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid();
begin
  perform 1 from card_offers where id = p_id and from_id = u and status = 'open' for update;
  if not found then raise exception 'That offer has already been answered.'; end if;
  perform public.fid_direct_back(p_id, 'withdrawn');
end $$;
-- Offers waiting for me, ones I've sent, and what came of them. Marks that news as seen.
create or replace function public.offers_mine() returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); r json;
begin
  select json_build_object(
    'got', (select coalesce(json_agg(x order by x.id desc), '[]'::json) from (select o.id, p.username who, o.parent is not null counter, o.note, o.created_at "at", o.give_coins, o.want_coins,
        public.fid_cards_json(o.give, o.give_owners) give, public.fid_cards_json(o.want, o.want_owners) want from card_offers o join profiles p on p.id = o.from_id where o.to_id = u and o.status = 'open' order by o.id desc limit 50) x),
    'sent', (select coalesce(json_agg(x order by x.id desc), '[]'::json) from (select o.id, p.username who, o.parent is not null counter, o.note, o.created_at "at", o.give_coins, o.want_coins,
        public.fid_cards_json(o.give, o.give_owners) give, public.fid_cards_json(o.want, o.want_owners) want from card_offers o join profiles p on p.id = o.to_id where o.from_id = u and o.status = 'open' order by o.id desc) x),
    'news', (select coalesce(json_agg(json_build_object('kind', n.kind, 'title', n.title, 'who', n.username, 'at', n.at, 'fresh', not n.seen) order by n.id desc), '[]'::json)
      from (select mn.*, f.title, p.username from market_news mn join films f on f.id = mn.film_id left join profiles p on p.id = mn.who where mn.user_id = u and mn.kind like 'd\_%' order by mn.id desc limit 15) n)) into r;
  update market_news set seen = true where user_id = u and not seen and kind like 'd\_%';
  return r;
end $$;
-- Blocking stops their offers, and sends back any already waiting between the two
create or replace function public.block_player(p_username text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); t uuid := public.fid_user_by_name(p_username); o record;
begin
  if t is null or t = u then raise exception 'Player not found.'; end if;
  if not p_on then delete from player_blocks where user_id = u and other = t; return; end if;
  insert into player_blocks values (u, t) on conflict do nothing;
  for o in select id from card_offers where status = 'open' and ((from_id = u and to_id = t) or (from_id = t and to_id = u)) order by id for update loop perform public.fid_direct_back(o.id, 'returned'); end loop;
  for o in select mo.id from market_offers mo join market_listings l on l.id = mo.listing_id where mo.status = 'open' and mo.player = t and l.seller = u loop perform public.fid_offer_back(o.id, 'declined'); end loop;
end $$;

revoke execute on function public.fid_take_card(uuid, bigint, int, boolean), public.fid_give_card(uuid, bigint, int), public.fid_can_give(uuid, bigint, int, bigint), public.fid_pull_card(uuid, bigint, int, uuid, bigint),
  public.fid_give_all(uuid, bigint[], int[], int), public.fid_cards_json(bigint[], int[]), public.fid_check_cards(uuid, bigint[], int[], bigint), public.fid_direct_back(bigint, text), public.fid_direct_gone(),
  public.fid_quick(text), public.fid_bulk(uuid), public.fid_note_ok(text) from public, anon, authenticated;
revoke execute on function public.card_keep(bigint, int), public.quick_sell(bigint[], int[]), public.quick_sell_all(int), public.my_cards(text, int, int, text, boolean), public.market_list(bigint, int, int),
  public.market_offer(bigint, bigint[], int, bigint[], int[], int[]), public.hide_my_cards(boolean), public.offer_send(text, bigint[], int[], bigint[], int[], int, int, text, bigint), public.offer_answer(bigint, boolean),
  public.offer_withdraw(bigint), public.offers_mine(), public.block_player(text, boolean), public.player_cards(text, text, text, int, int) from public, anon;
grant execute on function public.card_keep(bigint, int), public.quick_sell(bigint[], int[]), public.quick_sell_all(int), public.my_cards(text, int, int, text, boolean), public.market_list(bigint, int, int),
  public.market_offer(bigint, bigint[], int, bigint[], int[], int[]), public.hide_my_cards(boolean), public.offer_send(text, bigint[], int[], bigint[], int[], int, int, text, bigint), public.offer_answer(bigint, boolean),
  public.offer_withdraw(bigint), public.offers_mine(), public.block_player(text, boolean), public.player_cards(text, text, text, int, int) to authenticated;
grant execute on function public.player_cards(text, text, text, int, int) to anon;

-- Sells any cards straight away for a few coins, up to 500 at once. p_kept: the copy in the collection of each film,
-- otherwise the duplicates with those owner numbers.
create or replace function public.quick_sell_cards(p_films bigint[], p_owners int[], p_kept boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); total int := 0; o int; n int := coalesce(cardinality(p_films), 0); f record;
begin
  if n not between 1 and 500 then raise exception 'Pick between 1 and 500 cards to sell.'; end if;
  if p_kept and (select count(distinct x) from unnest(p_films) x) <> n then raise exception 'Something went wrong there. Try again.'; end if;
  for f in select x.film, x.owner, public.fid_quick(public.fid_card_json(x.film)->>'tier') v from unnest(p_films, p_owners) x(film, owner) order by x.film loop
    if p_kept then select owners[1] into o from film_cards where user_id = u and film_id = f.film for update; else o := f.owner; end if;
    if o is null then raise exception 'You don''t have one of those cards any more. Have another look.'; end if;
    perform public.fid_take_card(u, f.film, o, not p_kept);
    total := total + f.v;
  end loop;
  perform public.fid_add_coins(u, total, 'quick sell');
  return json_build_object('got', total, 'n', n, 'coins', (select coins from wallets where user_id = u));
end $$;
revoke execute on function public.quick_sell_cards(bigint[], int[], boolean) from public, anon;
grant execute on function public.quick_sell_cards(bigint[], int[], boolean) to authenticated;
do $$ declare d text := pg_get_functiondef('public.packs_info()'::regprocedure);
begin
  if d !~ '''values''' then
    execute replace(d, '''hidden'', (select', '''values'', json_build_object(''mythic'', public.fid_quick(''mythic''), ''legend'', public.fid_quick(''legend''), ''gold'', public.fid_quick(''gold''), ''silver'', public.fid_quick(''silver''), ''bronze'', public.fid_quick(''bronze'')),
    ''hidden'', (select');
  end if;
end $$;
