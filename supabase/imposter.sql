-- Imposter mode for rooms.
-- Everyone but the imposter is shown a film. The imposter gets one vague hint.
-- Players take turns saying one word about the film, then vote on who the imposter is.
-- Caught: everyone else gets 2 points, then the imposter can guess the film for 3 points
-- (which drops everyone else to 1). Not caught: the imposter gets 3 points.

alter table public.rooms drop constraint if exists rooms_mode_check;
alter table public.rooms add constraint rooms_mode_check check (mode in ('race', 'turns', 'imposter'));
alter table public.rooms
  add column if not exists rounds        int not null default 2,
  add column if not exists phase         text,
  add column if not exists phase_ends_at timestamptz,
  add column if not exists round_no      int not null default 0,
  add column if not exists film_id       bigint,
  add column if not exists hint          text,
  add column if not exists imposter      uuid,
  add column if not exists starter       uuid,
  add column if not exists word_round    int not null default 1,
  add column if not exists votes         jsonb not null default '{}',
  add column if not exists result        jsonb,
  add column if not exists used_films    bigint[] not null default '{}';
alter table public.room_players add column if not exists points int not null default 0;

-- A vague hint: a genre, a decade or roughly how long it is. Never the director or series.
create or replace function public.fid_imp_hint(p_film bigint) returns text
language plpgsql stable security definer set search_path = public as $$
declare f films; opts text[] := '{}';
begin
  select * into f from films where id = p_film;
  if f.genres is not null and array_length(f.genres, 1) > 0 then
    opts := opts || ('It''s ' || case when lower(f.genres[1]) ~ '^[aeiou]' then 'an ' else 'a ' end || lower(f.genres[1]) || ' film.');
  end if;
  if f.year is not null then opts := opts || ('It came out in the ' || (f.year / 10 * 10) || 's.'); end if;
  if f.runtime is not null then
    opts := opts || case when f.runtime >= 140 then 'It runs well over two hours.' when f.runtime >= 110 then 'It runs about two hours.' else 'It runs under two hours.' end;
  end if;
  if array_length(opts, 1) is null then return 'It''s a film.'; end if;
  return opts[1 + floor(random() * array_length(opts, 1))::int];
end $$;

-- Starts the next round: a new film, a new imposter, and a fresh first player.
create or replace function public.fid_imp_round(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; fid bigint; imp uuid; st uuid;
begin
  select * into r from rooms where id = p_room for update;
  select count(*) into n from room_players where room = r.id and out_at is null and not left_game;
  if n < 3 then perform public.fid_room_finish(r.id); return; end if;
  for i in 1..2 loop
    select id into fid from (
      select f.id from films f
      where f.poster is not null and not (f.id = any (r.used_films))
        and (r.category = 'any' or public.fid_cat_match(f, r.category))
      order by f.votes desc limit case when r.category = 'any' then 400 else 250 end) x
    order by random() limit 1;
    exit when fid is not null;
    r.used_films := '{}';
  end loop;
  if fid is null then perform public.fid_room_finish(r.id); return; end if;
  select id into imp from room_players where room = r.id and out_at is null and not left_game order by random() limit 1;
  select id into st from room_players where room = r.id and out_at is null and not left_game order by seat offset (r.round_no % n) limit 1;
  update rooms set round_no = r.round_no + 1, film_id = fid, hint = public.fid_imp_hint(fid), imposter = imp,
    starter = st, turn = st, word_round = 1, log = '[]', votes = '{}', result = null,
    phase = 'reveal', phase_ends_at = now() + interval '10 seconds', turn_ends_at = null,
    used_films = r.used_films || fid
  where id = r.id;
end $$;

-- After a word (or a missed turn): next player, next word round, or on to the vote.
create or replace function public.fid_imp_advance(p_room uuid, p_from timestamptz) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; said int;
begin
  select * into r from rooms where id = p_room;
  select count(*) into n from room_players where room = r.id and out_at is null and not left_game;
  select count(*) into said from jsonb_array_elements(r.log) e where (e->>'r')::int = r.word_round;
  if said >= n then r.word_round := r.word_round + 1; end if;
  if r.word_round > r.rounds then
    update rooms set word_round = r.word_round, phase = 'vote', phase_ends_at = now() + interval '60 seconds', turn = null, turn_ends_at = null where id = r.id;
  else
    update rooms set word_round = r.word_round, turn = public.fid_room_next(r.id, r.turn), turn_ends_at = p_from + make_interval(secs => r.seconds) where id = r.id;
  end if;
end $$;

-- Hands out the points for the round and shows the tally.
create or replace function public.fid_imp_award(p_room uuid, p_caught boolean, p_correct boolean, p_guess text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; pi int := 0; po int := 0;
begin
  select * into r from rooms where id = p_room;
  if not p_caught then pi := 3;
  elsif p_correct then pi := 3; po := 1;
  else po := 2; end if;
  update room_players set points = points + case when id = r.imposter then pi else po end
  where room = r.id and out_at is null and not left_game;
  update rooms set phase = 'tally', phase_ends_at = null, turn = null, turn_ends_at = null,
    result = coalesce(result, '{}') || jsonb_build_object('caught', p_caught, 'correct', p_correct, 'guess', p_guess, 'imp_pts', pi, 'other_pts', po)
  where id = r.id;
end $$;

-- Counts the votes. The imposter is caught if they got the most votes, ties included.
create or replace function public.fid_imp_count(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; counts jsonb; mx int; mine int; caught boolean;
begin
  select * into r from rooms where id = p_room;
  select coalesce(jsonb_object_agg(t, c), '{}'), coalesce(max(c), 0) into counts, mx
  from (select value as t, count(*)::int c from jsonb_each_text(r.votes) group by value) x;
  mine := coalesce((counts->>(r.imposter::text))::int, 0);
  caught := mx > 0 and mine = mx;
  update rooms set result = jsonb_build_object('votes', counts, 'caught', caught) where id = r.id;
  if caught then
    update rooms set phase = 'guess', phase_ends_at = now() + interval '45 seconds' where id = r.id;
  else
    perform public.fid_imp_award(r.id, false, false, null);
  end if;
end $$;

-- Moves an imposter room along. Returns true if anything changed.
create or replace function public.fid_imp_step(p_room uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; voted int; tp room_players;
begin
  select * into r from rooms where id = p_room;
  if r.status <> 'active' or r.phase is null or r.phase = 'tally' then return false; end if;
  select count(*) into n from room_players where room = r.id and out_at is null and not left_game;
  if n < 3 then perform public.fid_room_finish(r.id); return false; end if;
  if not exists (select 1 from room_players where id = r.imposter and out_at is null and not left_game) then
    update rooms set phase = 'tally', phase_ends_at = null, turn = null, turn_ends_at = null,
      result = jsonb_build_object('left', true) where id = r.id;
    return true;
  end if;
  if r.phase = 'reveal' then
    if now() < r.phase_ends_at then return false; end if;
    update rooms set phase = 'words', turn_ends_at = r.phase_ends_at + make_interval(secs => r.seconds) where id = r.id;
    return true;
  elsif r.phase = 'words' then
    select * into tp from room_players where id = r.turn;
    if tp.id is null or tp.out_at is not null or tp.left_game then
      update rooms set turn = public.fid_room_next(r.id, r.turn), turn_ends_at = now() + make_interval(secs => r.seconds) where id = r.id;
      return true;
    end if;
    if now() < r.turn_ends_at + interval '1 second' then return false; end if;
    update rooms set log = log || jsonb_build_object('p', r.turn, 'w', null, 'r', r.word_round) where id = r.id;
    perform public.fid_imp_advance(r.id, r.turn_ends_at);
    return true;
  elsif r.phase = 'vote' then
    select count(*) into voted from room_players p where p.room = r.id and p.out_at is null and not p.left_game and r.votes ? p.id::text;
    if voted < n and now() < r.phase_ends_at + interval '1 second' then return false; end if;
    perform public.fid_imp_count(r.id);
    return true;
  elsif r.phase = 'guess' then
    if now() < r.phase_ends_at + interval '1 second' then return false; end if;
    perform public.fid_imp_award(r.id, true, false, null);
    return true;
  end if;
  return false;
end $$;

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
  elsif r.mode = 'imposter' then
    update room_players p set place = x.pl from (
      select id, rank() over (order by points desc) pl from room_players where room = p_room) x
    where p.id = x.id;
  else
    -- last one standing wins, then in reverse order of going out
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
    -- an abandoned game ends after an hour on the tally screen
    if r.phase = 'tally' and r.started_at < now() - interval '3 hours' then perform public.fid_room_finish(r.id); return; end if;
    while guard < 30 and public.fid_imp_step(r.id) loop guard := guard + 1; end loop;
    return;
  end if;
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

drop function if exists public.room_create(text, int, text, text, int, text);
create or replace function public.room_create(p_mode text, p_seconds integer, p_token text default null, p_name text default null, p_avatar integer default 0, p_category text default 'any', p_rounds integer default 2)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare u uuid := auth.uid(); r rooms; me room_players; th text := md5(coalesce(p_token, ''));
begin
  if p_mode not in ('race', 'turns', 'imposter') then raise exception 'Unknown game mode.'; end if;
  if p_mode = 'race' and (p_seconds < 30 or p_seconds > 3600) then raise exception 'Head to head games can be 30 seconds to 60 minutes.'; end if;
  if p_mode = 'turns' and (p_seconds < 5 or p_seconds > 300) then raise exception 'Turns can be 5 seconds to 5 minutes.'; end if;
  if p_mode = 'imposter' and (p_seconds < 10 or p_seconds > 120) then raise exception 'Turns can be 10 seconds to 2 minutes.'; end if;
  if p_mode = 'imposter' and (coalesce(p_rounds, 0) < 1 or p_rounds > 5) then raise exception 'Pick 1 to 5 rounds of words.'; end if;
  if not public.fid_cat_ok(coalesce(p_category, 'any')) then raise exception 'Unknown category.'; end if;
  if (select count(*) from room_players p join rooms x on x.id = p.room
      where x.created_at > now() - interval '10 minutes' and p.joined_at = (select min(joined_at) from room_players where room = x.id)
        and ((u is not null and p.user_id = u) or (u is null and p.token_hash = th))) >= 6 then
    raise exception 'You''ve made a lot of rooms. Try again in a few minutes.';
  end if;
  insert into rooms (code, mode, seconds, category, rounds)
  values (public.fid_room_code(), p_mode, p_seconds, coalesce(p_category, 'any'), coalesce(p_rounds, 2)) returning * into r;
  me := public.fid_room_add(r.id, p_token, p_name, p_avatar);
  update rooms set host = me.id where id = r.id;
  return json_build_object('id', r.id, 'code', r.code);
end $function$;

create or replace function public.room_start(p_room uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; st timestamptz := now() + interval '4 seconds'; first uuid;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can start the game.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  if r.mode = 'imposter' and (select count(*) from room_players where room = r.id) < 3 then raise exception 'You need at least 3 players for Imposter.'; end if;
  if (select count(*) from room_players where room = r.id) < 2 then raise exception 'You need at least 2 players to start.'; end if;
  -- host goes first, then everyone else in the order they joined
  update room_players p set seat = x.s from (
    select id, row_number() over (order by (id = r.host) desc, joined_at) - 1 s from room_players where room = r.id) x
  where p.id = x.id;
  select id into first from room_players where room = r.id and seat = 0;
  if r.mode = 'imposter' then
    update rooms set status = 'active', started_at = now() where id = r.id;
    perform public.fid_imp_round(r.id);
  else
    update rooms set status = 'active', started_at = st,
      ends_at = case when r.mode = 'race' then st + make_interval(secs => r.seconds) end,
      turn = case when r.mode = 'turns' then first end,
      turn_ends_at = case when r.mode = 'turns' then st + make_interval(secs => r.seconds) end
    where id = r.id;
  end if;
  delete from room_invites where room = r.id;
end $$;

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
    if r.mode = 'imposter' then
      if r.host = me.id then
        select id into nh from room_players where room = r.id and out_at is null and not left_game order by seat limit 1;
        if nh is not null then update rooms set host = nh where id = r.id; end if;
      end if;
      perform public.fid_room_settle(r.id);
    elsif r.mode = 'turns' then
      if r.turn = me.id then
        update rooms set turn = public.fid_room_next(r.id, me.id), turn_ends_at = now() + make_interval(secs => r.seconds) where id = r.id;
      end if;
      perform public.fid_room_settle(r.id);
    elsif not exists (select 1 from room_players where room = r.id and not left_game) then
      perform public.fid_room_finish(r.id);
    end if;
  end if;
end $$;

-- Say your one word.
create or replace function public.room_imp_word(p_room uuid, p_word text, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players; w text := btrim(coalesce(p_word, '')); t text;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' or r.mode <> 'imposter' or r.phase <> 'words' then return json_build_object('status', 'over'); end if;
  if r.turn <> me.id then return json_build_object('status', 'wait'); end if;
  if w !~ '^[[:alnum:]''’.&-]{1,24}$' then raise exception 'One word only, no spaces.'; end if;
  if exists (select 1 from jsonb_array_elements(r.log) e where lower(e->>'w') = lower(w)) then
    raise exception 'Someone''s already said that word this round.';
  end if;
  if me.id <> r.imposter then
    select title into t from films where id = r.film_id;
    if exists (select 1 from regexp_split_to_table(lower(t), '[^[:alnum:]]+') x where length(x) >= 3 and x = lower(w)) then
      raise exception 'That word is in the film''s title. Try another.';
    end if;
  end if;
  update rooms set log = log || jsonb_build_object('p', me.id, 'w', w, 'r', r.word_round) where id = r.id;
  perform public.fid_imp_advance(r.id, now());
  return json_build_object('status', 'ok');
end $$;

-- Vote for who you think the imposter is. You can change your vote until everyone's voted.
create or replace function public.room_imp_vote(p_room uuid, p_player uuid, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' or r.mode <> 'imposter' or r.phase <> 'vote' then return json_build_object('status', 'over'); end if;
  if me.out_at is not null or me.left_game then return json_build_object('status', 'out'); end if;
  if p_player = me.id then raise exception 'You can''t vote for yourself.'; end if;
  if not exists (select 1 from room_players where id = p_player and room = r.id and out_at is null and not left_game) then
    raise exception 'That player isn''t in the game.';
  end if;
  update rooms set votes = votes || jsonb_build_object(me.id::text, p_player::text) where id = r.id;
  perform public.fid_room_settle(r.id);
  return json_build_object('status', 'ok');
end $$;

-- The caught imposter's one guess at the film.
create or replace function public.room_imp_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players; k text := public.fid_key(coalesce(p_guess, '')); ok boolean; t text;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' or r.mode <> 'imposter' or r.phase <> 'guess' then return json_build_object('status', 'over'); end if;
  if me.id <> r.imposter then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then raise exception 'Type the name of a film.'; end if;
  select title into t from films where id = r.film_id;
  ok := exists (select 1 from film_names where film_id = r.film_id and key = k)
        or (length(k) >= 6 and extensions.levenshtein_less_equal(k, public.fid_key(t), 2) <= 2);
  perform public.fid_imp_award(r.id, true, ok, btrim(p_guess));
  return json_build_object('status', 'ok', 'correct', ok, 'title', t);
end $$;

-- Host: start the next round, or end the game.
create or replace function public.room_imp_next(p_room uuid, p_end boolean default false, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can do that.'; end if;
  if r.status <> 'active' or r.mode <> 'imposter' or r.phase <> 'tally' then return; end if;
  if p_end then perform public.fid_room_finish(r.id); else perform public.fid_imp_round(r.id); end if;
end $$;

create or replace function public.room_state(p_room uuid, p_token text default null)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare r rooms; me room_players; done boolean; imp json; f films; amimp boolean; showfilm boolean;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  done := r.status = 'finished';
  if r.mode = 'imposter' and r.status = 'active' then
    select * into f from films where id = r.film_id;
    amimp := me.id = r.imposter;
    showfilm := r.phase = 'tally' or not amimp;
    imp := json_build_object(
      'phase', r.phase, 'phase_ends_at', r.phase_ends_at, 'round', r.round_no, 'word_round', r.word_round,
      'am_imposter', amimp,
      'film', case when showfilm then json_build_object('id', f.id, 'title', f.title, 'year', f.year, 'poster', f.poster) end,
      'hint', case when amimp or r.phase = 'tally' then r.hint end,
      'imposter', case when r.phase in ('guess', 'tally') then r.imposter end,
      'words', r.log,
      'voted', (select coalesce(json_agg(k), '[]'::json) from jsonb_object_keys(r.votes) k),
      'my_vote', r.votes->>(me.id::text),
      'result', case when r.phase in ('guess', 'tally') then r.result end);
  end if;
  return json_build_object(
    'id', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds, 'status', r.status, 'category', r.category, 'rounds', r.rounds,
    'server_now', now(), 'started_at', r.started_at, 'ends_at', r.ends_at, 'turn', r.turn, 'turn_ends_at', r.turn_ends_at,
    'me', me.id, 'host', r.host, 'signed_in', me.user_id is not null, 'imp', imp,
    'players', (select coalesce(json_agg(json_build_object(
        'id', p.id, 'name', p.name, 'avatar', p.avatar, 'guest', p.user_id is null, 'seat', p.seat,
        'out', p.out_at is not null, 'left', p.left_game, 'place', p.place, 'points', p.points,
        'count', case when done or r.mode = 'turns' or p.id = me.id then coalesce(array_length(p.found_ids, 1), 0) end,
        'films', case when done and r.mode <> 'imposter' then public.fid_titles(p.found_ids) end,
        'record', case when done and me.user_id is not null and p.user_id is not null and p.user_id <> me.user_id
                         and public.fid_are_friends(me.user_id, p.user_id) then public.fid_pair_record(me.user_id, p.user_id) end
      ) order by coalesce(p.seat, 99), p.joined_at), '[]'::json) from room_players p where p.room = r.id),
    'mine', public.fid_titles(me.found_ids),
    'log', case when r.mode = 'turns' then
      (select coalesce(json_agg(json_build_object('p', e->>'p', 't', e->>'t') order by n), '[]'::json)
       from jsonb_array_elements(r.log) with ordinality j(e, n)) end);
end $function$;

revoke execute on function public.fid_imp_hint(bigint), public.fid_imp_round(uuid), public.fid_imp_advance(uuid, timestamptz),
  public.fid_imp_award(uuid, boolean, boolean, text), public.fid_imp_count(uuid), public.fid_imp_step(uuid) from public, anon, authenticated;
grant execute on function public.room_create(text,int,text,text,int,text,int), public.room_imp_word(uuid,text,text),
  public.room_imp_vote(uuid,uuid,text), public.room_imp_guess(uuid,text,bigint,text), public.room_imp_next(uuid,boolean,text)
  to anon, authenticated;
