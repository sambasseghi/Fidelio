-- Imposter mode with 1 to 3 imposters.
-- 2 imposters need 4 or more players, 3 imposters need 6.
-- Votes: the top voted players, as many as there are imposters, ties included, are accused.
-- Each accused imposter is caught and gets one guess at the film.
-- Points: an imposter who escapes, or is caught but guesses the film, gets 3.
-- Everyone else gets 2 if every imposter is caught and none guessed the film,
-- 1 if only some were caught or one guessed it, and nothing if nobody was caught.

alter table public.rooms add column if not exists imposters int not null default 1;
alter table public.rooms add column if not exists imps uuid[] not null default '{}';

-- How many imposters a round can have with this many players.
create or replace function public.fid_imp_k(p_want int, p_players int) returns int
language sql immutable as $$
  select greatest(1, least(p_want, case when p_players >= 6 then 3 when p_players >= 4 then 2 else 1 end))
$$;

create or replace function public.fid_imp_round(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; fid bigint; ims uuid[]; st uuid;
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

-- Works out the points from who was caught and who guessed the film, then shows the tally.
drop function if exists public.fid_imp_award(uuid, boolean, boolean, text);
create or replace function public.fid_imp_award(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; caught uuid[]; g jsonb; ncaught int; nimps int; anyright boolean; po int;
begin
  select * into r from rooms where id = p_room;
  caught := coalesce(array(select jsonb_array_elements_text(r.result->'caught')::uuid), '{}');
  g := coalesce(r.result->'guesses', '{}');
  nimps := coalesce(array_length(r.imps, 1), 0);
  ncaught := coalesce(array_length(caught, 1), 0);
  anyright := exists (select 1 from jsonb_each(g) e where (e.value->>'correct')::boolean);
  po := case when ncaught = 0 then 0 when ncaught = nimps and not anyright then 2 else 1 end;
  update room_players p set points = points + case
      when p.id = any (r.imps) then case when not (p.id = any (caught)) or coalesce((g->(p.id::text)->>'correct')::boolean, false) then 3 else 0 end
      else po end
  where p.room = r.id and p.out_at is null and not p.left_game;
  update rooms set phase = 'tally', phase_ends_at = null, turn = null, turn_ends_at = null,
    result = coalesce(result, '{}') || jsonb_build_object('other_pts', po, 'all_caught', ncaught = nimps)
  where id = r.id;
end $$;

-- Counts the votes. The top voted players, as many as there are imposters, are accused.
create or replace function public.fid_imp_count(p_room uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; counts jsonb; k int; cut int; caught uuid[];
begin
  select * into r from rooms where id = p_room;
  select coalesce(jsonb_object_agg(t, c), '{}') into counts
  from (select value as t, count(*)::int c from jsonb_each_text(r.votes) group by value) x;
  k := coalesce(array_length(r.imps, 1), 1);
  select c into cut from (select (value)::int c from jsonb_each_text(counts) order by 1 desc offset k - 1 limit 1) x;
  if cut is null then select min((value)::int) into cut from jsonb_each_text(counts); end if;
  caught := coalesce(array(select i from unnest(r.imps) i
    where cut is not null and coalesce((counts->>(i::text))::int, 0) >= cut and coalesce((counts->>(i::text))::int, 0) > 0
      and exists (select 1 from room_players where id = i and out_at is null and not left_game)), '{}');
  update rooms set result = jsonb_build_object('votes', counts, 'caught', to_jsonb(caught), 'guesses', '{}'::jsonb) where id = r.id;
  if array_length(caught, 1) > 0 then
    update rooms set phase = 'guess', phase_ends_at = now() + interval '45 seconds' where id = r.id;
  else
    perform public.fid_imp_award(r.id);
  end if;
end $$;

create or replace function public.fid_imp_step(p_room uuid) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; n int; voted int; tp room_players; waiting int;
begin
  select * into r from rooms where id = p_room;
  if r.status <> 'active' or r.phase is null or r.phase = 'tally' then return false; end if;
  select count(*) into n from room_players where room = r.id and out_at is null and not left_game;
  if n < 3 then perform public.fid_room_finish(r.id); return false; end if;
  if not exists (select 1 from room_players where id = any (r.imps) and out_at is null and not left_game) then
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
    -- caught imposters still in the game who haven't guessed yet
    select count(*) into waiting from jsonb_array_elements_text(r.result->'caught') c
      join room_players p on p.id = c::uuid
    where p.out_at is null and not p.left_game and not (r.result->'guesses' ? c);
    if waiting > 0 and now() < r.phase_ends_at + interval '1 second' then return false; end if;
    perform public.fid_imp_award(r.id);
    return true;
  end if;
  return false;
end $$;

drop function if exists public.room_create(text, int, text, text, int, text, int);
create or replace function public.room_create(p_mode text, p_seconds integer, p_token text default null, p_name text default null, p_avatar integer default 0, p_category text default 'any', p_rounds integer default 2, p_imposters integer default 1)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare u uuid := auth.uid(); r rooms; me room_players; th text := md5(coalesce(p_token, ''));
begin
  if p_mode not in ('race', 'turns', 'imposter') then raise exception 'Unknown game mode.'; end if;
  if p_mode = 'race' and (p_seconds < 30 or p_seconds > 3600) then raise exception 'Head to head games can be 30 seconds to 60 minutes.'; end if;
  if p_mode = 'turns' and (p_seconds < 5 or p_seconds > 300) then raise exception 'Turns can be 5 seconds to 5 minutes.'; end if;
  if p_mode = 'imposter' and (p_seconds < 10 or p_seconds > 120) then raise exception 'Turns can be 10 seconds to 2 minutes.'; end if;
  if p_mode = 'imposter' and (coalesce(p_rounds, 0) < 1 or p_rounds > 5) then raise exception 'Pick 1 to 5 rounds of words.'; end if;
  if p_mode = 'imposter' and (coalesce(p_imposters, 0) < 1 or p_imposters > 3) then raise exception 'Pick 1 to 3 imposters.'; end if;
  if not public.fid_cat_ok(coalesce(p_category, 'any')) then raise exception 'Unknown category.'; end if;
  if (select count(*) from room_players p join rooms x on x.id = p.room
      where x.created_at > now() - interval '10 minutes' and p.joined_at = (select min(joined_at) from room_players where room = x.id)
        and ((u is not null and p.user_id = u) or (u is null and p.token_hash = th))) >= 6 then
    raise exception 'You''ve made a lot of rooms. Try again in a few minutes.';
  end if;
  insert into rooms (code, mode, seconds, category, rounds, imposters)
  values (public.fid_room_code(), p_mode, p_seconds, coalesce(p_category, 'any'), coalesce(p_rounds, 2), coalesce(p_imposters, 1)) returning * into r;
  me := public.fid_room_add(r.id, p_token, p_name, p_avatar);
  update rooms set host = me.id where id = r.id;
  return json_build_object('id', r.id, 'code', r.code);
end $function$;

create or replace function public.room_start(p_room uuid, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public
as $$
declare r rooms; me room_players; st timestamptz := now() + interval '4 seconds'; first uuid; n int;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can start the game.'; end if;
  if r.status <> 'lobby' then raise exception 'The game has already started.'; end if;
  select count(*) into n from room_players where room = r.id;
  if r.mode = 'imposter' then
    if r.imposters = 3 and n < 6 then raise exception 'You need 6 players for 3 imposters.'; end if;
    if r.imposters = 2 and n < 4 then raise exception 'You need at least 4 players for 2 imposters.'; end if;
    if n < 3 then raise exception 'You need at least 3 players for Imposter.'; end if;
  end if;
  if n < 2 then raise exception 'You need at least 2 players to start.'; end if;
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

-- The host can change the number of imposters in the lobby, as people join or leave.
create or replace function public.room_set_imposters(p_room uuid, p_count int, p_token text default null) returns void
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players;
begin
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null or r.host <> me.id then raise exception 'Only the host can change that.'; end if;
  if r.status <> 'lobby' or r.mode <> 'imposter' then return; end if;
  if p_count < 1 or p_count > 3 then raise exception 'Pick 1 to 3 imposters.'; end if;
  update rooms set imposters = p_count where id = r.id;
end $$;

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
  if not (me.id = any (r.imps)) then
    select title into t from films where id = r.film_id;
    if exists (select 1 from regexp_split_to_table(lower(t), '[^[:alnum:]]+') x where length(x) >= 3 and x = lower(w)) then
      raise exception 'That word is in the film''s title. Try another.';
    end if;
  end if;
  update rooms set log = log || jsonb_build_object('p', me.id, 'w', w, 'r', r.word_round) where id = r.id;
  perform public.fid_imp_advance(r.id, now());
  return json_build_object('status', 'ok');
end $$;

create or replace function public.room_imp_guess(p_room uuid, p_guess text, p_film bigint default null, p_token text default null) returns json
language plpgsql volatile security definer set search_path = public as $$
declare r rooms; me room_players; k text := public.fid_key(coalesce(p_guess, '')); ok boolean; t text;
begin
  perform public.fid_room_settle(p_room);
  select * into r from rooms where id = p_room for update;
  me := public.fid_room_me(p_room, p_token);
  if r.id is null or me.id is null then raise exception 'You''re not in this room.'; end if;
  if r.status <> 'active' or r.mode <> 'imposter' or r.phase <> 'guess' then return json_build_object('status', 'over'); end if;
  if not (r.result->'caught' ? me.id::text) or (r.result->'guesses' ? me.id::text) then return json_build_object('status', 'wait'); end if;
  if length(k) < 1 or length(p_guess) > 200 then raise exception 'Type the name of a film.'; end if;
  select title into t from films where id = r.film_id;
  ok := exists (select 1 from film_names where film_id = r.film_id and key = k)
        or (length(k) >= 6 and extensions.levenshtein_less_equal(k, public.fid_key(t), 2) <= 2);
  update rooms set result = jsonb_set(result, array['guesses', me.id::text], jsonb_build_object('guess', btrim(p_guess), 'correct', ok)) where id = r.id;
  perform public.fid_room_settle(r.id);
  return json_build_object('status', 'ok', 'correct', ok, 'title', t);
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
  return json_build_object(
    'id', r.id, 'code', r.code, 'mode', r.mode, 'seconds', r.seconds, 'status', r.status, 'category', r.category,
    'rounds', r.rounds, 'imposters', r.imposters,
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

revoke execute on function public.fid_imp_award(uuid), public.fid_imp_k(int, int) from public, anon, authenticated;
grant execute on function public.room_create(text,int,text,text,int,text,int,int), public.room_set_imposters(uuid,int,text)
  to anon, authenticated;
