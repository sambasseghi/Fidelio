-- 30 minute rounds replace 10 minute ones. Old 10 minute games and scores stay in the database.
alter table public.games drop constraint games_mode_check;
alter table public.games add constraint games_mode_check check (mode = any (array[1, 5, 10, 15, 20, 30]));
do $$
declare d text;
begin
  d := pg_get_functiondef('public.start_game(integer)'::regprocedure);
  execute replace(d, 'p_mode not in (1, 5, 10, 15)', 'p_mode not in (1, 5, 15, 30)');
  d := pg_get_functiondef('public.offline_game(uuid,integer,timestamptz,integer,bigint[])'::regprocedure);
  execute replace(d, 'p_mode not in (1, 5, 10, 15)', 'p_mode not in (1, 5, 10, 15, 30)');
  d := pg_get_functiondef('public.get_profile(text)'::regprocedure);
  execute replace(d, 'unnest(array[1, 5, 10, 15])', 'unnest(array[1, 5, 15, 30])');
end $$;
