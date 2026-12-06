-- Teams for Head to head and Turn by turn rooms.
-- Two teams of 1 to 3 players, at least 3 players in all: 2v1, 2v2, 3v1, 3v2 or 3v3.
-- Head to head: each team shares one list of films. The team with the most films wins.
-- Turn by turn: turns swap between the teams. A team is out when all its players are out.

alter table public.rooms add column if not exists teams boolean not null default false;
alter table public.rooms add column if not exists tlast jsonb not null default '{}';
alter table public.room_players add column if not exists team smallint check (team in (1, 2));

-- The team a new player joins: whichever has fewer players.
create or replace function public.fid_room_pick_team(p_room uuid, p_player uuid) returns smallint
language sql stable security definer set search_path = public as $$
  select case when (select count(*) from room_players where room = p_room and team = 1 and id <> p_player)
                 <= (select count(*) from room_players where room = p_room and team = 2 and id <> p_player)
              then 1 else 2 end::smallint
$$;

-- Remembers the last player to have a turn on each team, so turns rotate within a team.
create or replace function public.fid_rooms_tlast() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.tlast := coalesce(new.tlast, '{}') || jsonb_build_object((select team from room_players where id = new.turn)::text, new.turn);
  return new;
end $$;
drop trigger if exists rooms_tlast on public.rooms;
create trigger rooms_tlast before update of turn on public.rooms for each row
  when (new.teams and new.turn is not null and new.turn is distinct from old.turn)
  execute function public.fid_rooms_tlast();

-- Who goes next. With teams, turns swap between the teams.
create or replace function public.fid_room_next(p_room uuid, p_after uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare r rooms; ta smallint; tt smallint; ls int; nxt uuid;
begin
  select * into r from rooms where id = p_room;
  if r.teams and r.mode = 'turns' then
    select team into ta from room_players where id = p_after;
    ta := coalesce(ta, 2);
    tt := case when exists (select 1 from room_players where room = p_room and team = 3 - ta and out_at is null and not left_game) then 3 - ta else ta end;
    ls := coalesce((select seat from room_players where id = (r.tlast->>(tt::text))::uuid), -1);
    select id into nxt from room_players where room = p_room and team = tt and out_at is null and not left_game and seat > ls order by seat limit 1;
    if nxt is null then
      select id into nxt from room_players where room = p_room and team = tt and out_at is null and not left_game order by seat limit 1;
    end if;
    return nxt;
  end if;
  return coalesce(
    (select id from room_players where room = p_room and out_at is null and not left_game
       and seat > coalesce((select seat from room_players where id = p_after), -1) order by seat limit 1),
    (select id from room_players where room = p_room and out_at is null and not left_game order by seat limit 1));
end $$;

-- Host: turn teams on or off in the lobby.
create or replace function public.room_set_teams(p_room uuid, p_on boolean, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can change that.'; end if;
  if r.status <> 'lobby' or r.mode not in ('race', 'turns') then return; end if;
  update rooms set teams = p_on where id = r.id;
  if p_on then
    update room_players p set team = x.t from (
      select id, (case when row_number() over (order by joined_at) % 2 = 1 then 1 else 2 end)::smallint t
      from room_players where room = r.id) x
    where p.id = x.id;
  else
    update room_players set team = null where room = r.id;
  end if;
end $$;

-- Host: move a player to the other team.
create or replace function public.room_swap_team(p_room uuid, p_player uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players; p room_players;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can change teams.'; end if;
  if r.status <> 'lobby' or not r.teams then return; end if;
  select * into p from room_players where id = p_player and room = r.id;
  if p.id is null then raise exception 'That player isn''t in the room.'; end if;
  if (select count(*) from room_players where room = r.id and team = 3 - coalesce(p.team, 2)) >= 3 then
    raise exception 'That team is full. Teams can have up to 3 players.';
  end if;
  update room_players set team = 3 - coalesce(p.team, 2) where id = p.id;
end $$;

create or replace function public.fid_room_add(p_room uuid, p_token text, p_name text, p_avatar integer)
returns room_players language plpgsql security definer set search_path to 'public' as $function$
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
    if length(nm) < 2 or length(nm) > 16 or nm !~ '^[A-Za-z0-9_ .-]+$' then raise exception 'Pick a nickname of 2 to 16 letters or numbers.'; end if;
    if not public.fid_name_ok(replace(nm, ' ', '_')) then raise exception 'That nickname isn''t allowed. Please pick another.'; end if;
    if exists (select 1 from room_players where room = p_room and lower(name) = lower(nm)) then raise exception 'Someone in this room already has that nickname.'; end if;
    insert into room_players (room, token_hash, name, avatar) values (p_room, md5(p_token), nm, greatest(0, least(5, coalesce(p_avatar, 0)))) returning * into me;
  end if;
  if (select teams from rooms where id = p_room) then
    update room_players set team = public.fid_room_pick_team(p_room, me.id) where id = me.id returning * into me;
  end if;
  return me;
end $function$;

create or replace function public.room_start(p_room uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; st timestamptz := now() + interval '4 seconds'; first uuid; n int; t1 int; t2 int;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can start the game.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  select count(*), count(*) filter (where team = 1), count(*) filter (where team = 2) into n, t1, t2 from room_players where room = r.id;
  if r.mode = 'imposter' then
    if r.imposters = 3 and n < 6 then raise exception 'You need 6 players for 3 imposters.'; end if;
    if r.imposters = 2 and n < 4 then raise exception 'You need at least 4 players for 2 imposters.'; end if;
    if n < 3 then raise exception 'You need at least 3 players for Imposter.'; end if;
  end if;
  if r.teams and r.mode <> 'imposter' then
    if n < 3 then raise exception 'You need at least 3 players for teams.'; end if;
    if t1 < 1 or t2 < 1 or t1 > 3 or t2 > 3 or t1 + t2 <> n then raise exception 'Each team needs 1 to 3 players.'; end if;
  end if;
  if n < 2 then raise exception 'You need at least 2 players to start.'; end if;
  update room_players p set seat = x.s from (
    select id, row_number() over (order by (id = r.host) desc, joined_at) - 1 s from room_players where room = r.id) x
  where p.id = x.id;
  select id into first from room_players where room = r.id and seat = 0;
  if r.mode = 'imposter' then
    update rooms set status = 'active', started_at = now(), teams = false where id = r.id;
    perform public.fid_imp_round(r.id);
  else
    update rooms set status = 'active', started_at = st, tlast = '{}',
      ends_at = case when r.mode = 'race' then st + make_interval(secs => r.seconds) end,
      turn = case when r.mode = 'turns' then first end,
      turn_ends_at = case when r.mode = 'turns' then st + make_interval(secs => r.seconds) end
    where id = r.id;
  end if;
  delete from room_invites where room = r.id;
end $$;

create or replace function public.fid_room_finish(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room;
  if r.mode = 'imposter' then
    update room_players p set place = x.pl from (
      select id, rank() over (order by points desc) pl from room_players where room = p_room) x
    where p.id = x.id;
  elsif r.teams and r.mode = 'race' then
    -- each team's films counted once, however many teammates named them
    update room_players p set place = x.pl from (
      select t.team, rank() over (order by t.n desc) pl from (
        select tm.team, (select count(distinct f) from room_players q, unnest(q.found_ids) f where q.room = p_room and q.team = tm.team) n
        from (select distinct team from room_players where room = p_room) tm) t) x
    where p.room = p_room and p.team = x.team;
  elsif r.teams then
    update room_players p set place = x.pl from (
      select team, rank() over (order by bool_or(out_at is null and not left_game) desc, max(out_at) desc nulls first) pl
      from room_players where room = p_room group by team) x
    where p.room = p_room and p.team = x.team;
  elsif r.mode = 'race' then
    update room_players p set place = x.pl from (
      select id, rank() over (order by coalesce(array_length(found_ids, 1), 0) desc) pl from room_players where room = p_room) x
    where p.id = x.id;
  else
    update room_players p set place = x.pl from (
      select id, row_number() over (order by (out_at is null and not left_game) desc, out_at desc nulls last, coalesce(array_length(found_ids, 1), 0) desc) pl
      from room_players where room = p_room) x
    where p.id = x.id;
  end if;
  update rooms set status = 'finished', phase = null, finished_at = coalesce(finished_at, least(now(), coalesce(ends_at, now()))) where id = p_room;
end $$;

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
  if r.mode = 'imposter' then
    if r.phase = 'tally' and r.started_at < now() - interval '3 hours' then perform public.fid_room_finish(r.id); return; end if;
    while guard < 30 and public.fid_imp_step(r.id) loop guard := guard + 1; end loop;
    return;
  end if;
  if r.mode = 'race' then
    if now() > r.ends_at + interval '2 seconds' then perform public.fid_room_finish(r.id); end if;
    return;
  end if;
  loop
    -- with teams the game ends when only one team has anyone left
    select case when r.teams then count(distinct team) else count(*) end into alive
    from room_players where room = r.id and out_at is null and not left_game;
    if alive <= 1 then perform public.fid_room_finish(r.id); return; end if;
    exit when now() <= r.turn_ends_at + interval '1 second' or guard > 12;
    guard := guard + 1;
    update room_players set out_at = r.turn_ends_at where id = r.turn and out_at is null;
    r.turn := public.fid_room_next(r.id, r.turn);
    r.turn_ends_at := r.turn_ends_at + make_interval(secs => r.seconds);
    update rooms set turn = r.turn, turn_ends_at = r.turn_ends_at where id = r.id;
  end loop;
end $$;

create or replace function public.room_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; k text := public.fid_key(p_guess); mid bigint; mt text; mate text; tn int;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' then return json_build_object('status', 'over'); end if;
  if r.mode = 'imposter' then return json_build_object('status', 'wait'); end if;
  if now() < r.started_at then return json_build_object('status', 'notyet'); end if;
  if me.out_at is not null or me.left_game then return json_build_object('status', 'out'); end if;
  if r.mode = 'turns' and r.turn <> me.id then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then return json_build_object('status', 'none'); end if;
  if p_film is not null then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and fn.film_id = p_film limit 1;
  end if;
  if r.category <> 'any' and (mid is null or not public.fid_in_cat(mid, r.category)) then
    select f.id, f.title into mid, mt from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and public.fid_in_cat(f.id, r.category) order by fn.prio, f.votes desc limit 1;
  end if;
  if mid is null then select x.film_id, x.title into mid, mt from public.fid_match(p_guess) x limit 1; end if;
  if mid is null then return json_build_object('status', 'none'); end if;
  if not public.fid_in_cat(mid, r.category) then return json_build_object('status', 'notcat', 'title', mt); end if;
  if r.mode = 'race' then
    if mid = any (me.found_ids) then return json_build_object('status', 'dup', 'title', mt); end if;
    if r.teams then
      select name into mate from room_players where room = r.id and team = me.team and id <> me.id and mid = any (found_ids) limit 1;
      if mate is not null then return json_build_object('status', 'teamdup', 'title', mt, 'by', mate); end if;
    end if;
    update room_players set found_ids = found_ids || mid where id = me.id;
    if r.teams then
      select count(distinct f) into tn from room_players q, unnest(q.found_ids) f where q.room = r.id and q.team = me.team;
    end if;
    return json_build_object('status', 'ok', 'title', mt, 'count', coalesce(tn, coalesce(array_length(me.found_ids, 1), 0) + 1));
  end if;
  if exists (select 1 from room_players where room = r.id and mid = any (found_ids)) then
    return json_build_object('status', 'taken', 'title', mt,
      'by', (select name from room_players where room = r.id and mid = any (found_ids) limit 1), 'mine', mid = any (me.found_ids));
  end if;
  update room_players set found_ids = found_ids || mid where id = me.id;
  update rooms set log = log || jsonb_build_object('p', me.id, 't', mt),
    turn = public.fid_room_next(r.id, me.id), turn_ends_at = now() + make_interval(secs => r.seconds)
  where id = r.id;
  return json_build_object('status', 'ok', 'title', mt);
end $function$;

create or replace function public.room_state(p_room uuid, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; done boolean; imp json; f films; amimp boolean; showfilm boolean; teamtot json;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  done := r.status = 'finished';
  if r.mode = 'imposter' and r.status = 'active' then
    select * into f from films where id = r.film_id;
    amimp := me.id = any (r.imps);
    showfilm := r.phase = 'tally' or not amimp;
    imp := json_build_object(
      'phase', r.phase, 'phase_ends_at', r.phase_ends_at, 'round', r.round_no, 'word_round', r.word_round,
      'am_imposter', amimp, 'count', coalesce(array_length(r.imps, 1), 1),
      'film', case when showfilm then json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster) end,
      'hint', case when amimp or r.phase = 'tally' then r.hint end,
      'imposters', case when r.phase in ('guess', 'tally') then to_json(r.imps) end,
      'words', r.log,
      'voted', (select coalesce(json_agg(k), '[]'::json) from jsonb_object_keys(r.votes) k),
      'my_vote', r.votes->>(me.id::text),
      'result', case when r.phase in ('guess', 'tally') then r.result end);
  end if;
  if r.teams and r.mode <> 'imposter' then
    select json_object_agg(t.team, t.n) into teamtot from (
      select tm.team, (select count(distinct x) from room_players q, unnest(q.found_ids) x where q.room = r.id and q.team = tm.team) n
      from (select distinct team from room_players where room = r.id and team is not null) tm
      where done or r.mode = 'turns' or tm.team = me.team) t;
  end if;
  return json_build_object(
    'id', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds, 'status', r.status, 'category', r.category,
    'rounds', r.rounds, 'imposters', r.imposters, 'teams', r.teams and r.mode <> 'imposter', 'team_totals', teamtot,
    'server_now', now(), 'started_at', r.started_at, 'ends_at', r.ends_at, 'turn', r.turn, 'turn_ends_at', r.turn_ends_at,
    'me', me.id, 'host', r.host, 'signed_in', me.user_id is not null, 'imp', imp,
    'players', (select coalesce(json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'avatar', p.avatar, 'guest', p.user_id is null, 'seat', p.seat, 'team', p.team,
        'out', p.out_at is not null, 'left', p.left_game, 'place', p.place, 'points', p.points,
        'count', case when done or r.mode = 'turns' or p.id = me.id or (r.teams and p.team = me.team) then coalesce(array_length(p.found_ids, 1), 0) end,
        'films', case when done and r.mode <> 'imposter' then public.fid_titles(p.found_ids) end,
        'record', case when done and me.user_id is not null and p.user_id is not null and p.user_id <> me.user_id
                         and public.fid_are_friends(me.user_id, p.user_id) then public.fid_pair_record(me.user_id, p.user_id) end
      ) order by coalesce(p.seat, 99), p.joined_at), '[]'::json) from room_players p where p.room = r.id),
    'mine', case when r.teams and r.mode = 'race' and me.team is not null
      then public.fid_titles(coalesce((select array_agg(x order by q.joined_at, n) from room_players q, unnest(q.found_ids) with ordinality u(x, n)
                                       where q.room = r.id and q.team = me.team), '{}'))
      else public.fid_titles(me.found_ids) end,
    'log', case when r.mode = 'turns' then
      (select coalesce(json_agg(json_build_object('p', e->>'p', 't', e->>'t') order by n), '[]'::json)
       from jsonb_array_elements(r.log) with ordinality j(e, n)) end);
end $function$;

revoke execute on function public.fid_room_pick_team(uuid, uuid), public.fid_rooms_tlast() from public, anon, authenticated;
grant execute on function public.room_set_teams(uuid, boolean, text), public.room_swap_team(uuid, uuid, text) to anon, authenticated;
