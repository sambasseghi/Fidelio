-- =====================================================================
-- Rooms: play with up to 6 friends.
--   A host makes a room and gets a short private code. Anyone with the code
--   can join, guests included. Signed in hosts can also invite friends.
--   race  = head to head. Everyone plays at once, films hidden until the end.
--   turns = turn by turn. Take turns in order. Run out of time on your turn
--           and you're out. Last player standing wins. No repeats.
-- Guests are identified by a random secret their browser keeps.
-- Safe to run again.
-- =====================================================================

create table if not exists public.rooms (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  mode         text not null check (mode in ('race', 'turns')),
  seconds      int  not null check (seconds between 5 and 3600),
  status       text not null default 'lobby' check (status in ('lobby', 'active', 'finished', 'closed')),
  host         uuid,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ends_at      timestamptz,
  turn         uuid,
  turn_ends_at timestamptz,
  log          jsonb not null default '[]',
  finished_at  timestamptz
);
create index if not exists rooms_status on public.rooms (status, created_at);

create table if not exists public.room_players (
  id         uuid primary key default gen_random_uuid(),
  room       uuid not null references public.rooms(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  token_hash text,
  name       text not null,
  avatar     int not null default 0,
  joined_at  timestamptz not null default clock_timestamp(),
  seat       int,
  found_ids  bigint[] not null default '{}',
  out_at     timestamptz,
  left_game  boolean not null default false,
  place      int
);
create index if not exists room_players_room on public.room_players (room);
create index if not exists room_players_user on public.room_players (user_id);
create index if not exists room_players_token on public.room_players (token_hash);

create table if not exists public.room_invites (
  room       uuid not null references public.rooms(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room, user_id)
);

alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.room_invites enable row level security;
revoke all on public.rooms, public.room_players, public.room_invites from anon, authenticated;

-- Who is calling: a signed in player, or a guest proving who they are with their secret.
create or replace function public.fid_room_me(p_room uuid, p_token text) returns public.room_players
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := auth.uid(); p room_players;
begin
  if u is not null then select * into p from room_players where room = p_room and user_id = u;
  elsif coalesce(length(p_token), 0) >= 20 then select * into p from room_players where room = p_room and user_id is null and token_hash = md5(p_token);
  end if;
  return p;
end $$;

-- The next player still in, after the one whose turn it is.
create or replace function public.fid_room_next(p_room uuid, p_after uuid) returns uuid
language sql stable security definer set search_path = public
as $$
  with alive as (select id, seat from room_players where room = p_room and out_at is null and not left_game),
       cur as (select coalesce((select seat from room_players where id = p_after), -1) s)
  select coalesce((select id from alive, cur where seat > cur.s order by seat limit 1),
                  (select id from alive order by seat limit 1))
$$;

create or replace function public.fid_room_finish(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room;
  if r.mode = 'race' then
    update room_players p set place = x.pl from (
      select id, rank() over (order by coalesce(array_length(found_ids, 1), 0) desc) pl from room_players where room = p_room) x
    where p.id = x.id;
  else
    -- last one standing wins, then in reverse order of going out
    update room_players p set place = x.pl from (
      select id, row_number() over (order by (out_at is null and not left_game) desc, out_at desc nulls last, coalesce(array_length(found_ids, 1), 0) desc) pl
      from room_players where room = p_room) x
    where p.id = x.id;
  end if;
  update rooms set status = 'finished', finished_at = coalesce(finished_at, least(now(), coalesce(ends_at, now()))) where id = p_room;
end $$;

-- Moves a room along: ends games whose time is up, puts out players who ran out of time
-- on their turn, and closes old lobbies. Every room function calls it.
create or replace function public.fid_room_settle(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; alive int; guard int := 0;
begin
  select * into r from rooms where id = p_room for update;
  if not found then return; end if;
  if r.status = 'lobby' and r.created_at < now() - interval '2 hours' then
    update rooms set status = 'closed' where id = r.id; return;
  end if;
  if r.status <> 'active' then return; end if;
  if r.mode = 'race' then
    if now() > r.ends_at + interval '2 seconds' then perform public.fid_room_finish(r.id); end if;
    return;
  end if;
  loop
    select count(*) into alive from room_players where room = r.id and out_at is null and not left_game;
    if alive <= 1 then perform public.fid_room_finish(r.id); return; end if;
    exit when now() <= r.turn_ends_at + interval '1 second' or guard > 12;
    guard := guard + 1;
    update room_players set out_at = r.turn_ends_at where id = r.turn and out_at is null;
    r.turn := public.fid_room_next(r.id, r.turn);
    r.turn_ends_at := r.turn_ends_at + make_interval(secs => r.seconds);
    update rooms set turn = r.turn, turn_ends_at = r.turn_ends_at where id = r.id;
  end loop;
end $$;

create or replace function public.fid_room_code() returns text
language plpgsql volatile set search_path = public
as $$
declare abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..5 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from rooms where code = c and status in ('lobby', 'active'));
  end loop;
  return c;
end $$;

-- Adds the caller to a room. Signed in players use their username and avatar.
create or replace function public.fid_room_add(p_room uuid, p_token text, p_name text, p_avatar int) returns room_players
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := auth.uid(); me room_players; pr profiles; nm text := btrim(coalesce(p_name, ''));
begin
  me := public.fid_room_me(p_room, p_token);
  if me.id is not null then return me; end if;
  if (select count(*) from room_players where room = p_room) >= 6 then raise exception 'This room is full. Rooms hold up to 6 players.'; end if;
  if u is not null then
    select * into pr from profiles where id = u;
    if pr.banned then raise exception 'This account has been suspended.'; end if;
    insert into room_players (room, user_id, name, avatar) values (p_room, u, pr.username, pr.avatar) returning * into me;
  else
    if coalesce(length(p_token), 0) < 20 then raise exception 'Please refresh the page and try again.'; end if;
    if length(nm) < 2 or length(nm) > 16 or nm !~ '^[A-Za-z0-9_ .-]+$' then raise exception 'Pick a name of 2 to 16 letters or numbers.'; end if;
    if not public.fid_name_ok(replace(nm, ' ', '_')) then raise exception 'Please pick a different name.'; end if;
    if exists (select 1 from room_players where room = p_room and lower(name) = lower(nm)) then raise exception 'Someone in this room already has that name.'; end if;
    insert into room_players (room, token_hash, name, avatar) values (p_room, md5(p_token), nm, greatest(0, least(5, coalesce(p_avatar, 0)))) returning * into me;
  end if;
  return me;
end $$;

create or replace function public.room_create(p_mode text, p_seconds int, p_token text default null, p_name text default null, p_avatar int default 0) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := auth.uid(); r rooms; me room_players; th text := md5(coalesce(p_token, ''));
begin
  if p_mode not in ('race', 'turns') then raise exception 'Unknown game mode.'; end if;
  if p_mode = 'race' and (p_seconds < 30 or p_seconds > 3600) then raise exception 'Head to head games can be 30 seconds to 60 minutes.'; end if;
  if p_mode = 'turns' and (p_seconds < 5 or p_seconds > 300) then raise exception 'Turns can be 5 seconds to 5 minutes.'; end if;
  if (select count(*) from room_players p join rooms x on x.id = p.room
      where x.created_at > now() - interval '10 minutes' and p.joined_at = (select min(joined_at) from room_players where room = x.id)
        and ((u is not null and p.user_id = u) or (u is null and p.token_hash = th))) >= 6 then
    raise exception 'You''ve made a lot of rooms. Try again in a few minutes.';
  end if;
  insert into rooms (code, mode, seconds) values (public.fid_room_code(), p_mode, p_seconds) returning * into r;
  me := public.fid_room_add(r.id, p_token, p_name, p_avatar);
  update rooms set host = me.id where id = r.id;
  return json_build_object('id', r.id, 'code', r.code);
end $$;

create or replace function public.room_join(p_code text, p_token text default null, p_name text default null, p_avatar int default 0) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players;
begin
  select * into r from rooms where code = upper(btrim(p_code)) and status in ('lobby', 'active') order by created_at desc limit 1;
  if not found then raise exception 'No room with that code. Check it and try again.'; end if;
  perform public.fid_room_settle(r.id);
  select * into r from rooms where id = r.id;
  me := public.fid_room_me(r.id, p_token);
  if me.id is null and r.status <> 'lobby' then raise exception 'That game has already started.'; end if;
  if r.status not in ('lobby', 'active') then raise exception 'That room has closed.'; end if;
  me := public.fid_room_add(r.id, p_token, p_name, p_avatar);
  delete from room_invites where room = r.id and user_id = auth.uid();
  return json_build_object('id', r.id, 'code', r.code);
end $$;

create or replace function public.room_invite(p_room uuid, p_username text, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); o uuid := public.fid_user_by_name(p_username); r rooms; me room_players;
begin
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can invite people.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  if o is null or not public.fid_are_friends(u, o) then raise exception 'You can only invite friends.'; end if;
  if exists (select 1 from room_players where room = p_room and user_id = o) then return; end if;
  if (select count(*) from room_players where room = p_room) >= 6 then raise exception 'The room is full.'; end if;
  insert into room_invites (room, user_id) values (p_room, o) on conflict (room, user_id) do update set created_at = now();
end $$;

create or replace function public.room_decline(p_room uuid) returns void
language sql volatile security definer set search_path = public
as $$ delete from room_invites where room = p_room and user_id = auth.uid() $$;

-- Invites for the signed in player, and any room they're already in.
create or replace function public.my_rooms() returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); x record;
begin
  for x in select r.id from rooms r join room_players p on p.room = r.id where p.user_id = u and r.status in ('lobby', 'active') loop
    perform public.fid_room_settle(x.id);
  end loop;
  return json_build_object(
    'invites', (select coalesce(json_agg(json_build_object('room', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds,
                  'from', h.name, 'avatar', h.avatar, 'players', (select count(*) from room_players where room = r.id)) order by i.created_at desc), '[]'::json)
                from room_invites i join rooms r on r.id = i.room join room_players h on h.id = r.host
                where i.user_id = u and r.status = 'lobby' and i.created_at > now() - interval '30 minutes'),
    'current', (select r.id from rooms r join room_players p on p.room = r.id
                where p.user_id = u and r.status in ('lobby', 'active') and not p.left_game order by r.created_at desc limit 1));
end $$;

create or replace function public.room_kick(p_room uuid, p_player uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players;
begin
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can remove players.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  delete from room_players where id = p_player and room = p_room and id <> me.id;
end $$;

-- Leaving a lobby removes you (the host role passes on). Leaving during a game counts as going out.
create or replace function public.room_leave(p_room uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; nh uuid;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then return; end if;
  if r.status = 'lobby' then
    delete from room_players where id = me.id;
    if r.host = me.id then
      select id into nh from room_players where room = r.id order by joined_at limit 1;
      if nh is null then update rooms set status = 'closed' where id = r.id; else update rooms set host = nh where id = r.id; end if;
    end if;
  elsif r.status = 'active' then
    update room_players set left_game = true, out_at = coalesce(out_at, now()) where id = me.id;
    if r.mode = 'turns' then
      if r.turn = me.id then
        update rooms set turn = public.fid_room_next(r.id, me.id), turn_ends_at = now() + make_interval(secs => r.seconds) where id = r.id;
      end if;
      perform public.fid_room_settle(r.id);
    elsif not exists (select 1 from room_players where room = r.id and not left_game) then
      perform public.fid_room_finish(r.id);
    end if;
  end if;
end $$;

create or replace function public.room_start(p_room uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; st timestamptz := now() + interval '4 seconds'; first uuid;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can start the game.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  if (select count(*) from room_players where room = r.id) < 2 then raise exception 'You need at least 2 players to start.'; end if;
  -- host goes first, then everyone else in the order they joined
  update room_players p set seat = x.s from (
    select id, row_number() over (order by (id = r.host) desc, joined_at) - 1 s from room_players where room = r.id) x
  where p.id = x.id;
  select id into first from room_players where room = r.id and seat = 0;
  update rooms set status = 'active', started_at = st,
    ends_at = case when r.mode = 'race' then st + make_interval(secs => r.seconds) end,
    turn = case when r.mode = 'turns' then first end,
    turn_ends_at = case when r.mode = 'turns' then st + make_interval(secs => r.seconds) end
  where id = r.id;
  delete from room_invites where room = r.id;
end $$;

create or replace function public.fid_titles(ids bigint[]) returns json
language sql stable security definer set search_path = public
as $$ select coalesce(json_agg(f.title order by x.n), '[]'::json)
      from unnest(ids) with ordinality x(id, n) join films f on f.id = x.id $$;

-- Head to head record between two players with accounts, across 1 on 1 games and rooms.
create or replace function public.fid_pair_record(a uuid, b uuid) returns json
language sql stable security definer set search_path = public
as $$
  with g as (
    select case when winner = a then 1 when winner = b then -1 else 0 end v
      from duels where status = 'finished' and ((host = a and guest = b) or (host = b and guest = a))
    union all
    select sign(pb.place - pa.place)::int
      from room_players pa join room_players pb on pb.room = pa.room join rooms r on r.id = pa.room
      where pa.user_id = a and pb.user_id = b and r.status = 'finished' and pa.place is not null and pb.place is not null)
  select json_build_object('wins', count(*) filter (where v > 0), 'losses', count(*) filter (where v < 0), 'draws', count(*) filter (where v = 0)) from g
$$;

create or replace function public.room_state(p_room uuid, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; done boolean;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  done := r.status = 'finished';
  return json_build_object(
    'id', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds, 'status', r.status,
    'server_now', now(), 'started_at', r.started_at, 'ends_at', r.ends_at, 'turn', r.turn, 'turn_ends_at', r.turn_ends_at,
    'me', me.id, 'host', r.host, 'signed_in', me.user_id is not null,
    'players', (select coalesce(json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'avatar', p.avatar, 'guest', p.user_id is null, 'seat', p.seat,
        'out', p.out_at is not null, 'left', p.left_game, 'place', p.place,
        -- head to head keeps everyone else's films hidden until the end
        'count', case when done or r.mode = 'turns' or p.id = me.id then coalesce(array_length(p.found_ids, 1), 0) end,
        'films', case when done then public.fid_titles(p.found_ids) end,
        'record', case when done and me.user_id is not null and p.user_id is not null and p.user_id <> me.user_id
                         and public.fid_are_friends(me.user_id, p.user_id) then public.fid_pair_record(me.user_id, p.user_id) end
      ) order by coalesce(p.seat, 99), p.joined_at), '[]'::json) from room_players p where p.room = r.id),
    'mine', public.fid_titles(me.found_ids),
    'log', case when r.mode = 'turns' then
      (select coalesce(json_agg(json_build_object('p', e->>'p', 't', e->>'t') order by n), '[]'::json)
       from jsonb_array_elements(r.log) with ordinality j(e, n)) end);
end $$;

create or replace function public.room_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; k text := public.fid_key(p_guess); mid bigint; mt text;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' then return json_build_object('status', 'over'); end if;
  if now() < r.started_at then return json_build_object('status', 'notyet'); end if;
  if me.out_at is not null or me.left_game then return json_build_object('status', 'out'); end if;
  if r.mode = 'turns' and r.turn <> me.id then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then return json_build_object('status', 'none'); end if;
  if p_film is not null then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and fn.film_id = p_film limit 1;
  end if;
  if mid is null then select x.film_id, x.title into mid, mt from public.fid_match(p_guess) x limit 1; end if;
  if mid is null then return json_build_object('status', 'none'); end if;
  if r.mode = 'race' then
    if mid = any (me.found_ids) then return json_build_object('status', 'dup', 'title', mt); end if;
    update room_players set found_ids = found_ids || mid where id = me.id;
    return json_build_object('status', 'ok', 'title', mt, 'count', coalesce(array_length(me.found_ids, 1), 0) + 1);
  end if;
  -- turn by turn: nobody can name a film that's already been named
  if exists (select 1 from room_players where room = r.id and mid = any (found_ids)) then
    return json_build_object('status', 'taken', 'title', mt,
      'by', (select name from room_players where room = r.id and mid = any (found_ids) limit 1), 'mine', mid = any (me.found_ids));
  end if;
  update room_players set found_ids = found_ids || mid where id = me.id;
  update rooms set log = log || jsonb_build_object('p', me.id, 't', mt),
    turn = public.fid_room_next(r.id, me.id), turn_ends_at = now() + make_interval(secs => r.seconds)
  where id = r.id;
  return json_build_object('status', 'ok', 'title', mt);
end $$;

-- Record between you and a friend, shown on their profile. Only the two of you can see it.
create or replace function public.duel_record(p_username text) returns json
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); o uuid := public.fid_user_by_name(p_username);
begin
  if o is null or not public.fid_are_friends(u, o) then return null; end if;
  return public.fid_pair_record(u, o);
end $$;

revoke execute on function public.fid_room_me(uuid, text), public.fid_room_next(uuid, uuid), public.fid_room_finish(uuid),
  public.fid_room_settle(uuid), public.fid_room_code(), public.fid_room_add(uuid, text, text, int),
  public.fid_titles(bigint[]), public.fid_pair_record(uuid, uuid) from public, anon, authenticated;
grant execute on function
  public.room_create(text, int, text, text, int), public.room_join(text, text, text, int),
  public.room_kick(uuid, uuid, text), public.room_leave(uuid, text), public.room_start(uuid, text),
  public.room_state(uuid, text), public.room_guess(uuid, text, bigint, text)
  to anon, authenticated;
grant execute on function public.room_invite(uuid, text, text), public.room_decline(uuid), public.my_rooms(), public.duel_record(text) to authenticated;
