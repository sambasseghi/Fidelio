-- Daily streak: a full length solo game each UK day keeps it going.
-- Missing a whole day resets it to 0. Safe to run again.
alter table public.profiles add column if not exists streak int not null default 0;
alter table public.profiles add column if not exists best_streak int not null default 0;
alter table public.profiles add column if not exists streak_day date;

create or replace function public.fid_today() returns date
language sql stable set search_path = public
as $$ select (now() at time zone 'Europe/London')::date $$;

create or replace function public.fid_streak(p profiles) returns int
language sql stable set search_path = public
as $$ select case when p.streak_day >= public.fid_today() - 1 then p.streak else 0 end $$;

create or replace function public.fid_bump_streak(p_user uuid) returns boolean
language plpgsql volatile security definer set search_path = public
as $$
declare p profiles; t date := public.fid_today(); n int;
begin
  select * into p from profiles where id = p_user for update;
  if p.streak_day = t then return false; end if;
  n := case when p.streak_day = t - 1 then p.streak + 1 else 1 end;
  update profiles set streak = n, best_streak = greatest(best_streak, n), streak_day = t where id = p_user;
  return true;
end $$;
revoke execute on function public.fid_bump_streak(uuid) from public, anon, authenticated;
-- finish_game, my_profile and get_profile return the streak; see schema.sql.
-- Everyone can see anyone's streak: get_profile returns streak and best_streak for all,
-- and leaderboard returns a streak column (applied as the streaks_visible_to_all migration).
