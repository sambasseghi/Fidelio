-- =====================================================================
-- Versus: challenge a friend.
--   race  = head to head. Same timer for both, you can't see the other
--           player's films until the end. Most films wins.
--   turns = turn by turn. Each turn has its own timer. Name a film to pass
--           the turn over. Nobody can name a film already named. If your
--           timer runs out on your turn, the game ends and you lose.
-- Results are only visible to the two players.
-- Safe to run again.
-- =====================================================================

create table if not exists public.duels (
  id           uuid primary key default gen_random_uuid(),
  mode         text not null check (mode in ('race', 'turns')),
  seconds      int  not null check (seconds between 5 and 3600),
  host         uuid not null references public.profiles(id) on delete cascade,
  guest        uuid not null references public.profiles(id) on delete cascade,
  status       text not null default 'invited'
               check (status in ('invited', 'declined', 'cancelled', 'expired', 'active', 'finished')),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  ends_at      timestamptz,
  turn         uuid,
  turn_ends_at timestamptz,
  host_ids     bigint[] not null default '{}',
  guest_ids    bigint[] not null default '{}',
  log          jsonb not null default '[]',
  winner       uuid,
  ended_by     text,
  finished_at  timestamptz
);
create index if not exists duels_host on public.duels (host, status);
create index if not exists duels_guest on public.duels (guest, status);
alter table public.duels enable row level security;
revoke all on public.duels from anon, authenticated;

-- Finishes a game whose time is up, and expires old invites. Called by every versus function,
-- so games end on time without needing a background job.
create or replace function public.fid_duel_settle(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare d duels; hn int; gn int;
begin
  select * into d from duels where id = p_id for update;
  if not found then return; end if;
  if d.status = 'invited' and d.created_at < now() - interval '10 minutes' then
    update duels set status = 'expired' where id = d.id;
  elsif d.status = 'active' and d.mode = 'race' and now() > d.ends_at + interval '2 seconds' then
    hn := coalesce(array_length(d.host_ids, 1), 0); gn := coalesce(array_length(d.guest_ids, 1), 0);
    update duels set status = 'finished', finished_at = d.ends_at, ended_by = 'time',
      winner = case when hn > gn then d.host when gn > hn then d.guest end
    where id = d.id;
  elsif d.status = 'active' and d.mode = 'turns' and now() > d.turn_ends_at + interval '1 second' then
    -- whoever ran out of time on their turn loses
    update duels set status = 'finished', finished_at = d.turn_ends_at, ended_by = 'timeout',
      winner = case when d.turn = d.host then d.guest else d.host end
    where id = d.id;
  end if;
end $$;

create or replace function public.duel_invite(p_username text, p_mode text, p_seconds int) returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); o uuid := public.fid_user_by_name(p_username); x record; nid uuid;
begin
  if o is null then raise exception 'Player not found.'; end if;
  if o = u then raise exception 'You can''t challenge yourself.'; end if;
  if not public.fid_are_friends(u, o) then raise exception 'You can only challenge friends.'; end if;
  if p_mode not in ('race', 'turns') then raise exception 'Unknown game mode.'; end if;
  if p_mode = 'race' and (p_seconds < 30 or p_seconds > 3600) then raise exception 'Head to head games can be 30 seconds to 60 minutes.'; end if;
  if p_mode = 'turns' and (p_seconds < 5 or p_seconds > 300) then raise exception 'Turns can be 5 seconds to 5 minutes.'; end if;
  if exists (select 1 from profiles where id = o and banned) then raise exception 'Player not found.'; end if;
  for x in select id from duels where status in ('invited', 'active') and ((host = u and guest = o) or (host = o and guest = u)) loop
    perform public.fid_duel_settle(x.id);
  end loop;
  if exists (select 1 from duels where status in ('invited', 'active') and ((host = u and guest = o) or (host = o and guest = u))) then
    raise exception 'You already have a game or invite going with this friend.';
  end if;
  if (select count(*) from duels where host = u and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'Slow down a little. Try again in a minute.';
  end if;
  insert into duels (mode, seconds, host, guest) values (p_mode, p_seconds, u, o) returning id into nid;
  return nid;
end $$;

create or replace function public.duel_respond(p_id uuid, p_accept boolean) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); d duels; st timestamptz := now() + interval '4 seconds';
begin
  perform public.fid_duel_settle(p_id);
  select * into d from duels where id = p_id for update;
  if not found or d.guest <> u then raise exception 'Invite not found.'; end if;
  if d.status <> 'invited' then raise exception 'This invite has expired.'; end if;
  if not p_accept then update duels set status = 'declined' where id = d.id; return; end if;
  -- only one game at a time
  if exists (select 1 from duels where status = 'active' and (host = u or guest = u) and id <> d.id
             and ((mode = 'race' and ends_at > now()) or (mode = 'turns'))) then
    raise exception 'Finish your other versus game first.';
  end if;
  update duels set status = 'active', started_at = st,
    ends_at = case when d.mode = 'race' then st + make_interval(secs => d.seconds) end,
    turn = case when d.mode = 'turns' then d.host end,
    turn_ends_at = case when d.mode = 'turns' then st + make_interval(secs => d.seconds) end
  where id = d.id;
end $$;

-- Host can cancel an invite. During a game either player can leave, which counts as a loss.
create or replace function public.duel_leave(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); d duels;
begin
  perform public.fid_duel_settle(p_id);
  select * into d from duels where id = p_id for update;
  if not found or u not in (d.host, d.guest) then raise exception 'Game not found.'; end if;
  if d.status = 'invited' and d.host = u then update duels set status = 'cancelled' where id = d.id;
  elsif d.status = 'invited' then update duels set status = 'declined' where id = d.id;
  elsif d.status = 'active' then
    update duels set status = 'finished', finished_at = now(), ended_by = 'left',
      winner = case when u = d.host then d.guest else d.host end
    where id = d.id;
  end if;
end $$;

create or replace function public.fid_duel_titles(ids bigint[]) returns json
language sql stable security definer set search_path = public
as $$ select coalesce(json_agg(f.title order by x.n), '[]'::json)
      from unnest(ids) with ordinality x(id, n) join films f on f.id = x.id $$;

create or replace function public.fid_duel_record(a uuid, b uuid) returns json
language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'wins',   count(*) filter (where winner = a),
    'losses', count(*) filter (where winner = b),
    'draws',  count(*) filter (where winner is null))
  from duels where status = 'finished' and ((host = a and guest = b) or (host = b and guest = a))
$$;

create or replace function public.duel_state(p_id uuid) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); d duels; o uuid; op profiles; mine bigint[]; theirs bigint[]; done boolean;
begin
  perform public.fid_duel_settle(p_id);
  select * into d from duels where id = p_id;
  if not found or u not in (d.host, d.guest) then raise exception 'Game not found.'; end if;
  o := case when u = d.host then d.guest else d.host end;
  select * into op from profiles where id = o;
  mine := case when u = d.host then d.host_ids else d.guest_ids end;
  theirs := case when u = d.host then d.guest_ids else d.host_ids end;
  done := d.status = 'finished';
  return json_build_object(
    'id', d.id, 'mode', d.mode, 'seconds', d.seconds, 'status', d.status, 'is_host', u = d.host,
    'opponent', json_build_object('username', op.username, 'avatar', op.avatar),
    'server_now', now(), 'started_at', d.started_at, 'ends_at', d.ends_at,
    'my_turn', d.turn = u, 'turn_ends_at', d.turn_ends_at,
    'mine', public.fid_duel_titles(mine), 'my_count', coalesce(array_length(mine, 1), 0),
    -- head to head keeps the other player's films hidden until the end
    'theirs', case when done or d.mode = 'turns' then public.fid_duel_titles(theirs) end,
    'their_count', case when done or d.mode = 'turns' then coalesce(array_length(theirs, 1), 0) end,
    'log', case when d.mode = 'turns' then
      (select coalesce(json_agg(json_build_object('me', (e->>'by')::uuid = u, 't', e->>'t') order by n), '[]'::json)
       from jsonb_array_elements(d.log) with ordinality j(e, n)) end,
    'result', case when done then case when d.winner is null then 'draw' when d.winner = u then 'win' else 'loss' end end,
    'ended_by', d.ended_by,
    'record', case when done then public.fid_duel_record(u, o) end);
end $$;

create or replace function public.duel_guess(p_id uuid, p_guess text, p_film bigint default null) returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); d duels; k text := public.fid_key(p_guess); mid bigint; mt text; mine bigint[]; o uuid;
begin
  perform public.fid_duel_settle(p_id);
  select * into d from duels where id = p_id for update;
  if not found or u not in (d.host, d.guest) then raise exception 'Game not found.'; end if;
  if d.status <> 'active' then return json_build_object('status', 'over'); end if;
  if now() < d.started_at then return json_build_object('status', 'notyet'); end if;
  if d.mode = 'turns' and d.turn <> u then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then return json_build_object('status', 'none'); end if;
  if p_film is not null then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and fn.film_id = p_film limit 1;
  end if;
  if mid is null then select x.film_id, x.title into mid, mt from public.fid_match(p_guess) x limit 1; end if;
  if mid is null then return json_build_object('status', 'none'); end if;
  mine := case when u = d.host then d.host_ids else d.guest_ids end;
  if d.mode = 'race' then
    if mid = any (mine) then return json_build_object('status', 'dup', 'title', mt); end if;
    if u = d.host then update duels set host_ids = host_ids || mid where id = d.id;
    else update duels set guest_ids = guest_ids || mid where id = d.id; end if;
    return json_build_object('status', 'ok', 'title', mt, 'count', coalesce(array_length(mine, 1), 0) + 1);
  end if;
  -- turn by turn: a film can only be named once by either player
  if mid = any (d.host_ids) or mid = any (d.guest_ids) then
    return json_build_object('status', 'taken', 'title', mt, 'mine', mid = any (mine));
  end if;
  o := case when u = d.host then d.guest else d.host end;
  update duels set
    host_ids = case when u = d.host then host_ids || mid else host_ids end,
    guest_ids = case when u = d.guest then guest_ids || mid else guest_ids end,
    log = log || jsonb_build_object('by', u, 'id', mid, 't', mt),
    turn = o, turn_ends_at = now() + make_interval(secs => d.seconds)
  where id = d.id;
  return json_build_object('status', 'ok', 'title', mt);
end $$;

-- Invites and games for the signed in player. The site checks this every few seconds.
create or replace function public.my_duels() returns json
language plpgsql volatile security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); x record;
begin
  for x in select id from duels where status in ('invited', 'active') and (host = u or guest = u) loop
    perform public.fid_duel_settle(x.id);
  end loop;
  return json_build_object(
    'incoming', (select coalesce(json_agg(json_build_object('id', d.id, 'mode', d.mode, 'seconds', d.seconds,
                   'from', p.username, 'avatar', p.avatar) order by d.created_at desc), '[]'::json)
                 from duels d join profiles p on p.id = d.host where d.guest = u and d.status = 'invited'),
    'outgoing', (select coalesce(json_agg(json_build_object('id', d.id, 'mode', d.mode, 'seconds', d.seconds,
                   'to', p.username) order by d.created_at desc), '[]'::json)
                 from duels d join profiles p on p.id = d.guest where d.host = u and d.status = 'invited'),
    'active', (select coalesce(json_agg(json_build_object('id', d.id, 'mode', d.mode,
                   'with', p.username) order by d.started_at desc), '[]'::json)
               from duels d join profiles p on p.id = case when d.host = u then d.guest else d.host end
               where (d.host = u or d.guest = u) and d.status = 'active'));
end $$;

-- Head to head record between you and one friend. Only the two of you can see it.
create or replace function public.duel_record(p_username text) returns json
language plpgsql stable security definer set search_path = public
as $$
declare u uuid := public.fid_uid(); o uuid := public.fid_user_by_name(p_username);
begin
  if o is null or not public.fid_are_friends(u, o) then return null; end if;
  return public.fid_duel_record(u, o);
end $$;

revoke execute on function public.fid_duel_settle(uuid), public.fid_duel_titles(bigint[]), public.fid_duel_record(uuid, uuid) from public, anon, authenticated;
grant execute on function
  public.duel_invite(text, text, int), public.duel_respond(uuid, boolean), public.duel_leave(uuid),
  public.duel_state(uuid), public.duel_guess(uuid, text, bigint), public.my_duels(), public.duel_record(text)
  to authenticated;
