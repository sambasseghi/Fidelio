-- Changing your username: one change a week. Changes don't build up.
-- Usernames stay unique, ignoring capital letters.

alter table public.profiles add column if not exists username_changed_at timestamptz;

-- Whether you can change your name now, and if not, when you can.
create or replace function public.username_change_info() returns json
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); p profiles;
begin
  if u is null then raise exception 'Please sign in first.'; end if;
  select * into p from profiles where id = u;
  return json_build_object(
    'credits', case when p.username_changed_at is null or p.username_changed_at <= now() - interval '7 days' then 1 else 0 end,
    'next_at', case when p.username_changed_at > now() - interval '7 days' then p.username_changed_at + interval '7 days' end);
end $$;

create or replace function public.change_username(p_username text) returns json
language plpgsql volatile security definer set search_path = public as $$
declare u uuid := auth.uid(); p profiles; n text := btrim(coalesce(p_username, ''));
begin
  if u is null then raise exception 'Please sign in first.'; end if;
  select * into p from profiles where id = u for update;
  if p.id is null then raise exception 'Please sign in first.'; end if;
  if p.banned then raise exception 'This account has been suspended.'; end if;
  if p.username_changed_at > now() - interval '7 days' then
    raise exception 'You''ve already changed your username this week.';
  end if;
  if n = p.username then raise exception 'That''s already your username.'; end if;
  if n !~ '^[A-Za-z0-9_]{3,16}$' then raise exception 'Usernames need 3 to 16 letters, numbers or underscores.'; end if;
  if not public.fid_name_ok(n) then raise exception 'That username isn''t allowed. Please try another.'; end if;
  if exists (select 1 from profiles where lower(username) = lower(n) and id <> u) then
    raise exception 'That username is taken. Please try another.';
  end if;
  begin
    update profiles set username = n, username_changed_at = now() where id = u;
  exception when unique_violation then
    raise exception 'That username is taken. Please try another.';
  end;
  -- keep your name up to date in any room you're in
  update room_players rp set name = n from rooms r
  where rp.room = r.id and rp.user_id = u and r.status in ('lobby', 'active');
  return json_build_object('username', n, 'next_at', now() + interval '7 days');
end $$;

grant execute on function public.username_change_info(), public.change_username(text) to authenticated;
revoke execute on function public.username_change_info(), public.change_username(text) from anon;

-- Guests pick a nickname to play in a room. It isn't an account and only lasts for that room.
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
  return me;
end $function$;
