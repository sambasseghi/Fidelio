-- When an admin name points a shared title at the well known film (Birds of Prey),
-- the other film with that title still counts: typing the name again gives it, however few votes it has.
drop materialized view if exists public.film_alts;
create materialized view public.film_alts as
  with c as (
    select fn.key, f.id, min(fn.prio) as prio, max(f.votes) as votes
    from film_names fn join films f on f.id = fn.film_id
    where fn.key <> '' and (fn.prio = 0 or (fn.prio = 1 and (f.votes >= 250
          or exists (select 1 from film_names a where a.key = fn.key and a.prio = 0))))
    group by fn.key, f.id
  )
  select key, array_agg(id order by prio, votes desc) as ids from c group by key having count(*) > 1;
create unique index film_alts_key on public.film_alts (key);
revoke all on public.film_alts from anon, authenticated;

create or replace function public.fid_alt_film(p_key text, p_mid bigint, p_taken bigint[], p_cat text default 'any')
 returns bigint language sql stable security definer set search_path to 'public'
as $function$
  select case
    when not (p_mid = any (p_taken)) then p_mid
    when not exists (select 1 from film_names where film_id = p_mid and key = p_key and prio <= 1) then p_mid
    else coalesce((select f.id from film_names fn join films f on f.id = fn.film_id
                   where fn.key = p_key and not (f.id = any (p_taken))
                     and (fn.prio = 0 or (fn.prio = 1 and (f.votes >= 250
                          or exists (select 1 from film_names a where a.key = p_key and a.prio = 0))))
                     and (p_cat = 'any' or public.fid_in_cat(f.id, p_cat))
                   order by fn.prio, f.votes desc limit 1), p_mid)
  end
$function$;
