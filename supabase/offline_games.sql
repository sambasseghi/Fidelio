-- Games played offline are uploaded when the player is back online.
-- They count like any other game: best scores, the leaderboard, streaks and stats.
create or replace function public.fid_bump_streak_on(p_user uuid, p_day date)
returns boolean language plpgsql security definer set search_path = public as $$
declare p profiles; n int;
begin
  select * into p from profiles where id = p_user for update;
  -- only moves the streak forward: a day already counted, or older than the streak, changes nothing
  if p.streak_day is not null and p_day <= p.streak_day then return false; end if;
  n := case when p.streak_day = p_day - 1 then p.streak + 1 else 1 end;
  update profiles set streak = n, best_streak = greatest(best_streak, n), streak_day = p_day where id = p_user;
  return true;
end $$;
revoke execute on function public.fid_bump_streak_on(uuid, date) from public, anon, authenticated;

create or replace function public.offline_game(p_id uuid, p_mode int, p_started timestamptz, p_played_ms int, p_ids bigint[])
returns json language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); g games; ids bigint[]; played interval; full_len boolean; best int; rk bigint; tot bigint; bumped boolean := false; pr profiles;
begin
  if u is null then raise exception 'Sign in to save offline games.'; end if;
  if exists (select 1 from profiles where id = u and banned) then raise exception 'Not allowed.'; end if;
  -- sent twice after a dropped connection: the first copy stands
  if exists (select 1 from games where id = p_id) then
    if not exists (select 1 from games where id = p_id and user_id = u) then raise exception 'Not your game.'; end if;
    return json_build_object('saved', true, 'again', true);
  end if;
  if p_mode not in (1, 5, 10, 15) then raise exception 'Unknown round length.'; end if;
  if p_started > now() + interval '5 minutes' or p_started < now() - interval '30 days' then raise exception 'That game is too old to save.'; end if;
  -- only real films, each once, and no more than one a second
  select coalesce(array_agg(x order by o), '{}') into ids
    from (select distinct on (x) x, o from unnest(p_ids) with ordinality t(x, o) where x in (select id from films) order by x, o) s;
  if cardinality(ids) > p_mode * 60 then raise exception 'That score is not possible.'; end if;
  played := make_interval(secs => least(greatest(coalesce(p_played_ms, 0), 0), p_mode * 60000) / 1000.0);
  full_len := played >= make_interval(mins => p_mode) - interval '1 second';
  insert into games (id, user_id, mode, started_at, ends_at, finished_at, found_ids, guesses, score)
  values (p_id, u, p_mode, p_started, p_started + make_interval(mins => p_mode),
          case when full_len then p_started + make_interval(mins => p_mode) else p_started + played end,
          ids, cardinality(ids), cardinality(ids))
  returning * into g;
  perform public.fid_save_best(u, g);
  select score into best from best_scores where user_id = u and mode = g.mode;
  select x.rank, x.total into rk, tot from public.fid_rank(u, g.mode, null) x;
  if full_len then bumped := public.fid_bump_streak_on(u, (p_started at time zone 'Europe/London')::date); end if;
  select * into pr from profiles where id = u;
  return json_build_object('saved', true, 'score', g.score, 'best', best, 'rank', rk, 'total', tot,
    'streak', public.fid_streak(pr), 'best_streak', pr.best_streak, 'streak_up', bumped);
end $$;
grant execute on function public.offline_game(uuid, int, timestamptz, int, bigint[]) to authenticated;
