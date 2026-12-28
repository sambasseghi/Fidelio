-- Daily challenge: one category a day for everyone, one 5 minute try each, with its own board.
-- A new one starts at midnight UK time. Rows are made the first time a day is asked for.
-- To choose a day's category by hand, insert the row before that day starts.
create table if not exists public.daily_challenges (
  day date primary key,
  category text not null check (public.fid_cat_ok(category) and category <> 'any')
);
alter table public.daily_challenges enable row level security;
revoke all on public.daily_challenges from anon, authenticated;

alter table public.games add column if not exists daily date;
alter table public.games add column if not exists category text;
create unique index if not exists games_daily_once on public.games (user_id, daily) where daily is not null and user_id is not null;
create index if not exists games_daily_day on public.games (daily) where daily is not null;

create or replace function public.fid_daily(p_day date) returns public.daily_challenges
language plpgsql security definer set search_path = public as $$
declare d daily_challenges;
  cats text[] := array['decade:1990', 'genre:Horror', 'genre:Animation', 'genre:Comedy,decade:2000', 'marvel', 'decade:1980', 'genre:Science Fiction',
    'genre:Romance', 'best_picture', 'genre:Action,decade:1990', 'genre:Family', 'decade:2010', 'genre:Horror,decade:1980', 'genre:Crime', 'sequels',
    'genre:Animation,decade:2010', 'genre:War', 'decade:2000', 'genre:Fantasy', 'genre:Comedy,decade:1990', 'billion', 'genre:Thriller', 'classic',
    'genre:Romance,decade:2000', 'genre:Action,decade:2020', 'dc', 'genre:Mystery', 'genre:Comedy', 'decade:1970', 'genre:Horror,sequels',
    'genre:Adventure', 'genre:Science Fiction,decade:1990', 'genre:Animation,decade:2000', 'genre:Western', 'decade:2020', 'genre:Thriller,decade:1990',
    'foreign', 'genre:Family,decade:1990', 'genre:Horror,decade:2010', 'genre:Action,decade:1980', 'genre:History', 'genre:Comedy,decade:1980',
    'genre:Animation,sequels', 'genre:Music', 'genre:Romance,decade:1990', 'franchise', 'genre:Fantasy,decade:2000', 'genre:Crime,decade:1990', 'bw'];
begin
  select * into d from daily_challenges where day = p_day;
  if d.day is null then
    insert into daily_challenges values (p_day, cats[1 + mod(mod(p_day - date '2026-12-28', cardinality(cats)) + cardinality(cats), cardinality(cats))])
    on conflict (day) do nothing;
    select * into d from daily_challenges where day = p_day;
  end if;
  return d;
end $$;

-- The day's board: finished games only, highest first, and whoever got there first wins a tie.
create or replace function public.fid_daily_board(p_day date)
returns table(user_id uuid, score int, rk bigint, tot bigint)
language sql stable security definer set search_path = public as $$
  select g.user_id, g.score, row_number() over (order by g.score desc, coalesce(g.finished_at, g.ends_at)), count(*) over ()
  from games g join profiles p on p.id = g.user_id
  where g.daily = p_day and not p.banned and g.score > 0 and (g.finished_at is not null or g.ends_at < now())
$$;

create or replace function public.daily_info() returns json
language plpgsql security definer set search_path = public as $$
declare t date := public.fid_today(); d daily_challenges; u uuid := auth.uid(); mine games; y record;
begin
  d := public.fid_daily(t);
  if u is not null then select * into mine from games where user_id = u and daily = t; end if;
  select dc.category, p.username, b.score into y
    from daily_challenges dc join lateral public.fid_daily_board(dc.day) b on b.rk = 1 join profiles p on p.id = b.user_id
    where dc.day = t - 1;
  return json_build_object('day', t, 'category', d.category, 'minutes', 5,
    'ends_in', extract(epoch from ((t + 1)::timestamp at time zone 'Europe/London') - now())::int,
    'total', (select count(*) from public.fid_daily_board(t)),
    'mine', case when mine.id is not null then json_build_object('score', mine.score,
        'active', mine.finished_at is null and mine.ends_at > now(),
        'rank', (select b.rk from public.fid_daily_board(t) b where b.user_id = u)) end,
    'top', (select coalesce(json_agg(json_build_object('rank', b.rk, 'username', p.username, 'avatar', p.avatar, 'score', b.score,
                'is_me', b.user_id is not distinct from u) order by b.rk), '[]'::json)
            from public.fid_daily_board(t) b join profiles p on p.id = b.user_id where b.rk <= 10),
    'yesterday', case when y.username is not null then json_build_object('category', y.category, 'username', y.username, 'score', y.score) end);
end $$;

-- Starts today's try, or picks up one that is still running after a refresh.
create or replace function public.start_daily() returns json
language plpgsql security definer set search_path = public as $$
declare t date := public.fid_today(); d daily_challenges; u uuid := auth.uid(); g games;
begin
  if u is not null and exists (select 1 from profiles where id = u and banned) then raise exception 'This account has been suspended.'; end if;
  d := public.fid_daily(t);
  if u is not null then
    select * into g from games where user_id = u and daily = t;
    if g.id is not null and (g.finished_at is not null or g.ends_at <= now()) then
      raise exception 'You''ve already played today''s challenge. A new one starts at midnight.';
    end if;
  end if;
  if g.id is null then
    begin
      insert into games (user_id, mode, ends_at, daily, category) values (u, 5, now() + interval '5 minutes', t, d.category) returning * into g;
    exception when unique_violation then
      select * into g from games where user_id = u and daily = t;
    end;
  end if;
  return json_build_object('id', g.id, 'ends_at', g.ends_at, 'server_now', now(), 'category', g.category, 'day', g.daily,
    'found', (select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title) order by x.o), '[]'::json)
              from unnest(g.found_ids) with ordinality x(id, o) join films f on f.id = x.id));
end $$;

create or replace function public.daily_film_ids() returns bigint[]
language sql security definer set search_path = public as $$ select public.fid_cat_ids((public.fid_daily(public.fid_today())).category) $$;

revoke execute on function public.fid_daily(date), public.fid_daily_board(date) from public, anon, authenticated;
grant execute on function public.daily_info(), public.start_daily(), public.daily_film_ids() to anon, authenticated;

-- Daily games never touch the ordinary boards, as they're harder than an open round.
create or replace function public.fid_save_best(p_user uuid, g games) returns void
language plpgsql security definer set search_path = public as $$
begin
  if g.score <= 0 or g.daily is not null then return; end if;
  insert into best_scores (user_id, mode, score, game_id, achieved_at)
  values (p_user, g.mode, g.score, g.id, coalesce(g.finished_at, now()))
  on conflict (user_id, mode) do update
    set score = excluded.score, game_id = excluded.game_id, achieved_at = excluded.achieved_at
    where excluded.score > best_scores.score;
end $$;

create or replace function public.finish_game(p_game uuid) returns json
language plpgsql security definer set search_path = public as $$
declare g games; rk bigint; tot bigint; best int; prev int; isnew boolean := false; full_len boolean; bumped boolean := false; pr profiles;
begin
  select * into g from games where id = p_game for update;
  if not found then raise exception 'Game not found.'; end if;
  if g.user_id is not null and g.user_id is distinct from auth.uid() then raise exception 'Not your game.'; end if;
  if g.finished_at is null then
    update games set finished_at = least(now(), ends_at) where id = g.id returning * into g;
  end if;
  -- played right to the end, not stopped early
  full_len := g.finished_at >= g.ends_at;
  if g.user_id is not null and not exists (select 1 from profiles where id = g.user_id and banned) then
    if g.daily is not null then
      select b.rk, b.tot into rk, tot from public.fid_daily_board(g.daily) b where b.user_id = g.user_id;
    else
      select score into prev from best_scores where user_id = g.user_id and mode = g.mode and game_id is distinct from g.id;
      perform public.fid_save_best(g.user_id, g);
      select score, game_id = g.id into best, isnew from best_scores where user_id = g.user_id and mode = g.mode;
      select x.rank, x.total into rk, tot from public.fid_rank(g.user_id, g.mode, null) x;
    end if;
    if full_len then bumped := public.fid_bump_streak(g.user_id); end if;
    select * into pr from profiles where id = g.user_id;
  end if;
  return json_build_object('score', g.score, 'mode', g.mode, 'saved', g.user_id is not null,
    'films', (select coalesce(json_agg(f.title order by x.ord), '[]'::json)
              from unnest(g.found_ids) with ordinality x(fid, ord) join films f on f.id = x.fid),
    'best', best, 'rank', rk, 'total', tot,
    'new_best', coalesce(isnew, false) and prev is not null, 'prev_best', prev,
    'full', full_len, 'streak', case when pr.id is not null then public.fid_streak(pr) end,
    'best_streak', pr.best_streak, 'streak_up', bumped, 'daily', g.daily, 'category', g.category);
end $$;

create or replace function public.claim_game(p_game uuid) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := public.fid_uid(); g games;
begin
  select * into g from games where id = p_game for update;
  if not found or g.user_id is not null or g.started_at < now() - interval '24 hours'
     or (g.daily is not null and exists (select 1 from games where user_id = u and daily = g.daily)) then
    return json_build_object('claimed', false);
  end if;
  update games set user_id = u, finished_at = coalesce(finished_at, least(now(), ends_at))
  where id = g.id returning * into g;
  perform public.fid_save_best(u, g);
  return json_build_object('claimed', true, 'score', g.score, 'mode', g.mode, 'daily', g.daily);
end $$;

-- Answers in a daily game must be in its category. If the best known film with a name isn't,
-- another film with exactly that name can still count.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.auto_guess(uuid,text,boolean,bigint)'::regprocedure);
  if d !~ 'notcat' then
    n := replace(d, '  if not p_force and exists (', $x$  if g.category is not null and not public.fid_in_cat(m.film_id, g.category) then
    r := json_build_object('status', 'notcat', 'title', m.title, 'count', g.score);
    select f.id as film_id, f.title, f.year, f.votes into m
    from film_names fn join films f on f.id = fn.film_id
    where fn.key = k and public.fid_in_cat(f.id, g.category) order by fn.prio, f.votes desc limit 1;
    if m.film_id is null then return r; end if;
  end if;
  if not p_force and exists ($x$);
    n := replace(n, 'public.fid_alt_film(k, m.film_id, g.found_ids)', 'public.fid_alt_film(k, m.film_id, g.found_ids, coalesce(g.category, ''any''))');
    if n !~ 'notcat' or n !~ 'coalesce\(g\.category' then raise exception 'auto_guess not patched'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.submit_guess(uuid,text)'::regprocedure);
  if d !~ 'notcat' then
    n := replace(d, 'declare g games; m record;', 'declare g games; m record; t0 text;');
    n := regexp_replace(n, '  if m\.film_id = any \(g\.found_ids\) then', $x$  if g.category is not null and not public.fid_in_cat(m.film_id, g.category) then
    t0 := m.title;
    select f.id as film_id, f.title, f.year into m from film_names fn join films f on f.id = fn.film_id
    where fn.key = public.fid_key(p_guess) and public.fid_in_cat(f.id, g.category) order by fn.prio, f.votes desc limit 1;
    if m.film_id is null then return json_build_object('status', 'notcat', 'title', t0, 'count', g.score); end if;
  end if;
  if m.film_id = any (g.found_ids) then$x$);
    n := replace(n, 'public.fid_alt_film(public.fid_key(p_guess), m.film_id, g.found_ids)', 'public.fid_alt_film(public.fid_key(p_guess), m.film_id, g.found_ids, coalesce(g.category, ''any''))');
    if n !~ 'notcat' or n !~ 'coalesce\(g\.category' then raise exception 'submit_guess not patched'; end if;
    execute n;
  end if;
end $$;
