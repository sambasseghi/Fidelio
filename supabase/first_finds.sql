-- Films in a game that nobody had ever named before, in any solo game or room.
create or replace function public.game_first_finds(p_game uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare g games;
begin
  select * into g from games where id = p_game;
  if g.id is null or (g.user_id is not null and g.user_id is distinct from auth.uid()) then return '[]'::json; end if;
  return (select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title, 'year', f.year)), '[]'::json)
    from films f where f.id = any (g.found_ids)
      and not exists (select 1 from games o where o.found_ids @> array[f.id] and o.id <> g.id and o.started_at <= g.started_at)
      and not exists (select 1 from room_players rp join rooms r on r.id = rp.room
                      where rp.found_ids @> array[f.id] and r.started_at <= g.started_at));
end $$;
grant execute on function public.game_first_finds(uuid) to anon, authenticated;
