-- The player market. Players sell spare or prized cards for any price, or trade them.
-- A card on sale, and any cards and coins in an offer, are taken out of the player's hands until it ends,
-- so nothing can be sold twice. The game itself never buys or sells.
create table if not exists public.market_listings (
  id bigint generated always as identity primary key,
  seller uuid not null references auth.users(id) on delete cascade,
  film_id bigint not null references public.films(id) on delete cascade,
  price int check (price between 1 and 5000000), -- null: trades only
  status text not null default 'open' check (status in ('open', 'sold', 'swapped', 'cancelled')),
  buyer uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists market_open on public.market_listings (created_at desc) where status = 'open';
create index if not exists market_film on public.market_listings (film_id, status, closed_at desc);
create index if not exists market_seller on public.market_listings (seller, status);
create table if not exists public.market_offers (
  id bigint generated always as identity primary key,
  listing_id bigint not null references public.market_listings(id) on delete cascade,
  player uuid not null references auth.users(id) on delete cascade,
  cards bigint[] not null default '{}',
  coins int not null default 0 check (coins between 0 and 5000000),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'withdrawn', 'returned')),
  created_at timestamptz not null default now()
);
alter table public.market_offers add column if not exists wants bigint[] not null default '{}'; -- more of the seller's cards, asked for on top of the one listed
create unique index if not exists market_one_offer on public.market_offers (listing_id, player) where status = 'open';
create index if not exists market_offers_player on public.market_offers (player, status);
create table if not exists public.market_news (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null, -- sold, offer, accepted, declined, returned
  film_id bigint not null references public.films(id) on delete cascade,
  who uuid references auth.users(id) on delete set null,
  coins int,
  seen boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists market_news_user on public.market_news (user_id, at desc);
alter table public.market_listings enable row level security;
alter table public.market_offers enable row level security;
alter table public.market_news enable row level security;
revoke all on public.market_listings, public.market_offers, public.market_news from anon, authenticated;

-- ---------- moving cards and coins ----------
create or replace function public.fid_take_card(p_user uuid, p_film bigint) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select copies into n from film_cards where user_id = p_user and film_id = p_film for update;
  if n is null then raise exception 'You don''t have that card any more.'; end if;
  if n > 1 then update film_cards set copies = copies - 1 where user_id = p_user and film_id = p_film;
  else delete from film_cards where user_id = p_user and film_id = p_film; end if;
end $$;
create or replace function public.fid_give_card(p_user uuid, p_film bigint) returns void
language sql security definer set search_path = public as $$
  insert into film_cards (user_id, film_id) values (p_user, p_film) on conflict (user_id, film_id) do update set copies = film_cards.copies + 1
$$;
create or replace function public.fid_spend(p_user uuid, p_amount int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare have bigint;
begin
  if p_amount = 0 then return; end if;
  select coins into have from wallets where user_id = p_user for update;
  if coalesce(have, 0) < p_amount then raise exception 'You need % more coins for that.', p_amount - coalesce(have, 0); end if;
  perform public.fid_add_coins(p_user, -p_amount, p_reason);
end $$;
create or replace function public.fid_news(p_user uuid, p_kind text, p_film bigint, p_who uuid, p_coins int default null) returns void
language sql security definer set search_path = public as $$
  insert into market_news (user_id, kind, film_id, who, coins) values (p_user, p_kind, p_film, p_who, p_coins)
$$;
-- Ends an offer and hands everything in it back
create or replace function public.fid_offer_back(p_offer bigint, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o market_offers; c bigint;
begin
  update market_offers set status = p_status where id = p_offer and status = 'open' returning * into o;
  if o.id is null then return; end if;
  foreach c in array o.cards loop perform public.fid_give_card(o.player, c); end loop;
  perform public.fid_add_coins(o.player, o.coins, 'offer back');
end $$;
-- Every offer still open on a listing goes back when it ends another way
create or replace function public.fid_offers_back(p_listing bigint, p_film bigint, p_seller uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  for o in select id, player from market_offers where listing_id = p_listing and status = 'open' order by player loop
    perform public.fid_offer_back(o.id, 'returned');
    perform public.fid_news(o.player, 'returned', p_film, p_seller);
  end loop;
end $$;
-- If a seller deletes their account, other players still get back what they offered
create or replace function public.fid_listing_gone() returns trigger
language plpgsql security definer set search_path = public as $$
declare o record;
begin
  if old.status = 'open' then
    for o in select mo.id from market_offers mo join auth.users u on u.id = mo.player where mo.listing_id = old.id and mo.status = 'open' loop
      perform public.fid_offer_back(o.id, 'returned');
    end loop;
  end if;
  return old;
end $$;
drop trigger if exists market_listing_gone on public.market_listings;
create trigger market_listing_gone before delete on public.market_listings for each row execute function public.fid_listing_gone();
revoke execute on function public.fid_take_card(uuid, bigint), public.fid_give_card(uuid, bigint), public.fid_spend(uuid, int, text),
  public.fid_news(uuid, text, bigint, uuid, int), public.fid_offer_back(bigint, text), public.fid_offers_back(bigint, bigint, uuid), public.fid_listing_gone()
  from public, anon, authenticated;

-- ---------- what players can do ----------
-- What a card is going for, to help set a price
create or replace function public.market_price(p_film bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'low', (select min(l.price) from market_listings l where l.film_id = p_film and l.status = 'open'),
    'open', (select count(*) from market_listings l where l.film_id = p_film and l.status = 'open'),
    'last', (select l.price from market_listings l where l.film_id = p_film and l.status = 'sold' order by l.closed_at desc limit 1),
    'copies', coalesce((select copies from film_cards where user_id = auth.uid() and film_id = p_film), 0))
$$;

create or replace function public.market_list(p_film bigint, p_price int default null) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); nid bigint;
begin
  if p_price is not null and (p_price < 1 or p_price > 5000000) then raise exception 'Pick a price from 1 to 5,000,000 coins.'; end if;
  perform pg_advisory_xact_lock(hashtext('market' || u::text));
  if (select count(*) from market_listings where seller = u and status = 'open') >= 50 then raise exception 'You can have 50 cards on the market at once.'; end if;
  perform public.fid_take_card(u, p_film);
  insert into market_listings (seller, film_id, price) values (u, p_film, p_price) returning id into nid;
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
  perform public.fid_give_card(u, l.film_id);
end $$;

create or replace function public.market_buy(p_id bigint, p_price int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings;
begin
  select * into l from market_listings where id = p_id for update;
  if l.id is null or l.status <> 'open' then raise exception 'Too late. That card has gone.'; end if;
  if l.seller = u then raise exception 'That''s your own card.'; end if;
  if l.price is null then raise exception 'That card is for trades only.'; end if;
  if l.price is distinct from p_price then raise exception 'The price has changed. Have another look.'; end if;
  insert into wallets (user_id) select x from unnest(array[u, l.seller]) x order by x on conflict do nothing;
  perform 1 from wallets where user_id in (u, l.seller) order by user_id for update;
  update market_listings set status = 'sold', buyer = u, closed_at = now() where id = p_id;
  -- the buyer's own open offer on this card comes back first, so those coins can go towards it
  perform public.fid_offer_back(o.id, 'withdrawn') from market_offers o where o.listing_id = p_id and o.player = u and o.status = 'open';
  perform public.fid_spend(u, l.price, 'market');
  perform public.fid_add_coins(l.seller, l.price, 'market');
  perform public.fid_give_card(u, l.film_id);
  perform public.fid_offers_back(p_id, l.film_id, l.seller);
  perform public.fid_news(l.seller, 'sold', l.film_id, u, l.price);
  return json_build_object('card', public.fid_card_json(l.film_id), 'coins', (select coins from wallets where user_id = u),
    'copies', (select copies from film_cards where user_id = u and film_id = l.film_id));
end $$;

-- How many copies of a card a seller could hand over: the ones in their collection, and any others they have on sale
create or replace function public.fid_can_give(p_seller uuid, p_film bigint, p_not bigint) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select copies from film_cards where user_id = p_seller and film_id = p_film), 0)
    + (select count(*) from market_listings where seller = p_seller and film_id = p_film and status = 'open' and id <> p_not)::int
$$;
revoke execute on function public.fid_can_give(uuid, bigint, bigint) from public, anon, authenticated;

-- The seller's other cards, to pick from in a trade
create or replace function public.trade_cards(p_id bigint, p_q text default null) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'title', title, 'year', year, 'poster', poster, 'rating', rating, 'tier', t, 'copies', n) order by k desc, rating desc, id), '[]'::json)
  from (select f.id, f.title, f.year, f.poster, f.rating, h.n, x.t, array_position(array['bronze', 'silver', 'gold', 'legend', 'mythic'], x.t) k
        from market_listings l
          cross join lateral (select film_id, sum(c)::int n from (
              select film_id, copies c from film_cards where user_id = l.seller
              union all select film_id, 1 from market_listings where seller = l.seller and status = 'open' and id <> l.id) a group by film_id) h
          join films f on f.id = h.film_id
          cross join lateral (select coalesce(public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster), 'bronze') t) x
        where l.id = p_id and l.status = 'open' and auth.uid() is not null and l.seller <> auth.uid() and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
        order by k desc, f.rating desc, f.id limit 120) s
$$;

-- A trade: up to 10 cards and some coins, for the listed card and up to 9 more of the seller's
drop function if exists public.market_offer(bigint, bigint[], int);
create or replace function public.market_offer(p_id bigint, p_cards bigint[], p_coins int default 0, p_wants bigint[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings; c bigint; w record; mine bigint[] := coalesce(p_cards, '{}'); wants bigint[] := coalesce(p_wants, '{}');
begin
  if cardinality(mine) > 10 then raise exception 'You can offer up to 10 cards.'; end if;
  if cardinality(wants) > 9 then raise exception 'You can ask for up to 10 cards.'; end if;
  if coalesce(p_coins, 0) < 0 or p_coins > 5000000 then raise exception 'You can add up to 5,000,000 coins.'; end if;
  if cardinality(mine) = 0 and coalesce(p_coins, 0) = 0 then raise exception 'Add a card or some coins to your side.'; end if;
  select * into l from market_listings where id = p_id for update;
  if l.id is null or l.status <> 'open' then raise exception 'Too late. That card has gone.'; end if;
  if l.seller = u then raise exception 'That''s your own card.'; end if;
  if exists (select 1 from market_offers where listing_id = p_id and player = u and status = 'open') then raise exception 'You already have a trade in for this card.'; end if;
  if (select count(*) from market_offers where player = u and status = 'open') >= 20 then raise exception 'You can have 20 trades in at once.'; end if;
  for w in select x, count(*) n from unnest(wants) x group by x loop
    if public.fid_can_give(l.seller, w.x, p_id) < w.n then raise exception 'They don''t have % any more.', coalesce((select title from films where id = w.x), 'one of those cards'); end if;
  end loop;
  foreach c in array mine loop perform public.fid_take_card(u, c); end loop;
  perform public.fid_spend(u, coalesce(p_coins, 0), 'offer');
  insert into market_offers (listing_id, player, cards, coins, wants) values (p_id, u, mine, coalesce(p_coins, 0), wants);
  perform public.fid_news(l.seller, 'offer', l.film_id, u);
end $$;

create or replace function public.market_withdraw(p_offer bigint) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); lid bigint;
begin
  select listing_id into lid from market_offers where id = p_offer and player = u;
  perform 1 from market_listings where id = lid for update;
  if not exists (select 1 from market_offers where id = p_offer and player = u and status = 'open') then raise exception 'That offer has already been answered.'; end if;
  perform public.fid_offer_back(p_offer, 'withdrawn');
end $$;

drop function if exists public.market_answer(bigint, boolean);
create or replace function public.market_answer(p_offer bigint, p_yes boolean, p_wants int default 0) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); l market_listings; o market_offers; m market_listings; c bigint;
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
  -- the other cards asked for come from the collection, or off the market if that's where they are. If any have gone, none of this happens.
  foreach c in array o.wants loop
    if exists (select 1 from film_cards where user_id = u and film_id = c) then perform public.fid_take_card(u, c);
    else
      select * into m from market_listings where seller = u and film_id = c and status = 'open' and id <> l.id order by id limit 1 for update;
      if m.id is null then raise exception 'You don''t have % any more, so this trade can''t go ahead.', (select title from films where id = c); end if;
      update market_listings set status = 'swapped', buyer = o.player, closed_at = now() where id = m.id;
      perform public.fid_offers_back(m.id, m.film_id, u);
    end if;
    perform public.fid_give_card(o.player, c);
  end loop;
  update market_listings set status = 'swapped', buyer = o.player, closed_at = now() where id = l.id;
  foreach c in array o.cards loop perform public.fid_give_card(u, c); end loop;
  perform public.fid_add_coins(u, o.coins, 'market');
  perform public.fid_give_card(o.player, l.film_id);
  perform public.fid_news(o.player, 'accepted', l.film_id, u);
  perform public.fid_offers_back(l.id, l.film_id, u);
end $$;

-- ---------- what players see ----------
create or replace function public.market_browse(p_q text default null, p_tier text default null, p_sort text default 'new', p_film bigint default null, p_offset int default 0) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', x.id, 'price', x.price, 'seller', x.username, 'mine', x.mine, 'at', x.created_at, 'card', public.fid_card_json(x.film_id),
      'have', coalesce((select copies from film_cards where user_id = auth.uid() and film_id = x.film_id), 0),
      'offered', exists (select 1 from market_offers o where o.listing_id = x.id and o.player = auth.uid() and o.status = 'open')) order by x.n), '[]'::json)
  from (select s.*, row_number() over () n from (
    select l.id, l.price, l.film_id, l.created_at, p.username, l.seller = auth.uid() mine
    from market_listings l join films f on f.id = l.film_id join profiles p on p.id = l.seller
    where l.status = 'open' and not coalesce(p.banned, false) and auth.uid() is not null
      and (p_film is null or l.film_id = p_film)
      and (coalesce(p_q, '') = '' or strpos(lower(f.title), lower(p_q)) > 0)
      and (p_tier is null or public.fid_card_tier(f.id, f.rating::numeric, f.votes, f.poster) = p_tier)
    order by case when p_sort = 'low' then l.price end asc nulls last, case when p_sort = 'high' then l.price end desc nulls last, l.created_at desc, l.id desc
    offset greatest(p_offset, 0) limit 40) s) x
$$;

-- My cards on sale with their offers, the offers I've made, and what's happened. Marks the news as seen.
create or replace function public.market_mine() returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); r json;
begin
  select json_build_object(
    'selling', (select coalesce(json_agg(json_build_object('id', l.id, 'price', l.price, 'card', public.fid_card_json(l.film_id),
        'offers', (select coalesce(json_agg(json_build_object('id', o.id, 'who', p.username, 'coins', o.coins,
            'cards', (select coalesce(json_agg(public.fid_card_json(c)), '[]'::json) from unnest(o.cards) c), 'wants', (select coalesce(json_agg(public.fid_card_json(c)), '[]'::json) from unnest(o.wants) c)) order by o.id), '[]'::json)
          from market_offers o join profiles p on p.id = o.player where o.listing_id = l.id and o.status = 'open')) order by l.created_at desc), '[]'::json)
      from market_listings l where l.seller = u and l.status = 'open'),
    'offers', (select coalesce(json_agg(json_build_object('id', o.id, 'coins', o.coins, 'seller', p.username, 'card', public.fid_card_json(l.film_id),
        'cards', (select coalesce(json_agg(public.fid_card_json(c)), '[]'::json) from unnest(o.cards) c), 'wants', (select coalesce(json_agg(public.fid_card_json(c)), '[]'::json) from unnest(o.wants) c)) order by o.id desc), '[]'::json)
      from market_offers o join market_listings l on l.id = o.listing_id join profiles p on p.id = l.seller where o.player = u and o.status = 'open'),
    'news', (select coalesce(json_agg(json_build_object('kind', n.kind, 'title', n.title, 'who', n.username, 'coins', n.coins, 'at', n.at, 'fresh', not n.seen) order by n.id desc), '[]'::json)
      from (select mn.*, f.title, p.username from market_news mn join films f on f.id = mn.film_id left join profiles p on p.id = mn.who where mn.user_id = u order by mn.id desc limit 20) n)) into r;
  update market_news set seen = true where user_id = u and not seen;
  delete from market_news where user_id = u and at < now() - interval '60 days';
  return r;
end $$;
revoke execute on function public.market_price(bigint), public.market_list(bigint, int), public.market_cancel(bigint), public.market_buy(bigint, int),
  public.market_offer(bigint, bigint[], int, bigint[]), public.trade_cards(bigint, text), public.market_withdraw(bigint), public.market_answer(bigint, boolean, int),
  public.market_browse(text, text, text, bigint, int), public.market_mine() from public, anon;
grant execute on function public.market_price(bigint), public.market_list(bigint, int), public.market_cancel(bigint), public.market_buy(bigint, int),
  public.market_offer(bigint, bigint[], int, bigint[]), public.trade_cards(bigint, text), public.market_withdraw(bigint), public.market_answer(bigint, boolean, int),
  public.market_browse(text, text, text, bigint, int), public.market_mine() to authenticated;
