-- Films in a game that the player had never named in any earlier game.
create or replace function public.game_new_films(p_game uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); g games;
begin
  select * into g from games where id = p_game and user_id = u;
  if u is null or g.id is null then return null; end if;
  return json_build_object(
    'first', not exists (select 1 from games o where o.user_id = u and o.id <> g.id and o.started_at < g.started_at and cardinality(o.found_ids) > 0),
    'films', (select coalesce(json_agg(json_build_object('id', f.id, 'title', f.title) order by f.title), '[]'::json)
      from films f where f.id = any (g.found_ids)
        and not exists (select 1 from games o where o.user_id = u and o.id <> g.id and o.started_at < g.started_at and o.found_ids @> array[f.id])));
end $$;
grant execute on function public.game_new_films(uuid) to authenticated;
revoke execute on function public.game_new_films(uuid) from anon;
