-- Marvel and DC are worked out from who made the film, but plenty (Batman 1989, Blade, Venom 2) don't
-- credit Marvel or DC in the film data. Those are listed here by hand and count as well.
insert into film_lists (list, film_id)
select v.list, f.id from (values
  ('dc', array[268,364,414,415,2661,125249,93560,14919,15805,21683,16234,64202,1924,8536,9531,11411,95414,41800,9651,314,889737,8854,17918,19142,69336,65584,161620,645488]),
  ('marvel', array[36647,36586,32219,580489,912649,526896,539972,634492,177572,10658,8867,22059,225914,225925,65294,26881,26883,19593,197467,197481,257346,169934,284019,528222,509080])
) v(list, ids) join films f on f.id = any (v.ids) on conflict do nothing;
do $$
declare d text; n text; c text;
begin
  d := pg_get_functiondef('public.fid_cat_match1'::regproc); n := d;
  if d !~ 'l\.list = p_cat' then
    n := replace(n, 'where c ilike ''Marvel%'')', 'where c ilike ''Marvel%'') or exists (select 1 from film_lists l where l.list = p_cat and l.film_id = f.id)');
    n := replace(n, 'where c ~* ''^DC( |$)'')', 'where c ~* ''^DC( |$)'') or exists (select 1 from film_lists l where l.list = p_cat and l.film_id = f.id)');
    if length(n) < length(d) + 150 then raise exception 'match not patched'; end if;
    execute n;
  end if;
  d := pg_get_functiondef('public.fid_cat_ids1'::regproc); n := d;
  if d !~ 'l\.list = c' then
    n := replace(n, 'where x ilike ''Marvel%'')', 'where x ilike ''Marvel%'') or exists (select 1 from film_lists l where l.list = c and l.film_id = f.id)');
    n := replace(n, 'where x ~* ''^DC( |$)'')', 'where x ~* ''^DC( |$)'') or exists (select 1 from film_lists l where l.list = c and l.film_id = f.id)');
    if length(n) < length(d) + 150 then raise exception 'ids not patched'; end if;
    execute n;
  end if;
end $$;
refresh materialized view public.film_groups;
